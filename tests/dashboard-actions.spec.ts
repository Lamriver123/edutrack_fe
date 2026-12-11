import { expect, test, type Page, type Route } from "@playwright/test";

const receiptId = "6a9c3a55b1285e2c15bbc742";
const receiptNumber = "HD-DASH-001";
const user = {
  id: "dashboard-teacher",
  fullName: "Giáo viên dashboard",
  email: "dashboard@example.test",
  role: "teacher",
  isEmailVerified: true,
};

async function setup(page: Page) {
  await page.clock.setFixedTime(new Date("2026-12-11T02:00:00Z"));
  await page.addInitScript((profile) => {
    localStorage.setItem(
      "edutrack.accessToken",
      `header.${btoa(JSON.stringify({ sub: profile.id, exp: 4102444800 }))}.signature`,
    );
    localStorage.setItem("edutrack.user", JSON.stringify(profile));
  }, user);
  const state: {
    paid: boolean;
    failChart: boolean;
    holdYear?: string;
    heldChart?: Route;
    holdPayment: boolean;
    heldPayment?: Route;
    failPayment: boolean;
    chartRequests: string[];
    payments: unknown[];
  } = {
    paid: false,
    failChart: false,
    holdPayment: false,
    failPayment: false,
    chartRequests: [],
    payments: [],
  };
  const chart = (year: string) =>
    year === "all"
      ? {
          year: null,
          points: [
            { period: 2024, issuedAmount: 500000, collectedAmount: 450000 },
            { period: 2025, issuedAmount: 700000, collectedAmount: 600000 },
            {
              period: 2026,
              issuedAmount: 300000,
              collectedAmount: state.paid ? 300000 : 100000,
            },
          ],
        }
      : {
          year: Number(year),
          points: Array.from({ length: 12 }, (_, index) => ({
            period: index + 1,
            issuedAmount: index === 5 ? 700000 : 0,
            collectedAmount: index === 5 ? 600000 : 0,
          })),
        };
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/dashboard/overview") {
      const stats = {
        issuedAmount: 300000,
        paidAmount: state.paid ? 300000 : 100000,
        outstandingAmount: state.paid ? 0 : 200000,
        paidReceiptCount: state.paid ? 1 : 0,
        pendingReceiptCount: state.paid ? 0 : 1,
        receiptCount: 1,
      };
      return route.fulfill({
        json: {
          generatedAt: "2026-12-11T02:00:00Z",
          today: "2026-12-11",
          stats: {
            activeClassCount: 1,
            activeStudentCount: 1,
            todaySessionCount: 0,
            unreadNotificationCount: 0,
            pendingPaymentCount: state.paid ? 0 : 1,
          },
          revenue: {
            year: 2026,
            availableYears: [2026, 2025, 2024],
            monthly: Array.from({ length: 12 }, (_, index) => ({
              month: index + 1,
              issuedAmount: index === 0 ? 300000 : 0,
              collectedAmount: index === 11 ? stats.paidAmount : 0,
            })),
            overall: stats,
            currentMonth: stats,
            collectedThisMonth: stats.paidAmount,
          },
          todayLessons: [],
          pendingPayments: state.paid
            ? []
            : [
                {
                  id: receiptId,
                  receiptNumber,
                  classId: "class",
                  className: "Tiếng Anh",
                  studentName: "Nguyễn An",
                  parentName: "Phụ huynh An",
                  parentPhone: "0900000000",
                  totalAmount: 300000,
                  paidAmount: 100000,
                  remainingAmount: 200000,
                  paymentStatus: "partially_paid",
                  pdfStatus: "generated",
                  lessonCount: 3,
                  periodStart: "2026-01-01",
                  periodEnd: "2026-01-15",
                },
              ],
        },
      });
    }
    if (url.pathname === "/api/dashboard/revenue") {
      const year = url.searchParams.get("year")!;
      state.chartRequests.push(year);
      if (state.holdYear === year) {
        state.heldChart = route;
        return;
      }
      if (state.failChart)
        return route.fulfill({
          status: 503,
          json: { message: "Chưa tải được biểu đồ." },
        });
      return route.fulfill({ json: chart(year) });
    }
    if (url.pathname === `/api/receipts/${receiptId}/payment`) {
      state.payments.push(route.request().postDataJSON());
      if (state.failPayment)
        return route.fulfill({
          status: 503,
          json: { message: "Chưa lưu được thanh toán." },
        });
      if (state.holdPayment) {
        state.heldPayment = route;
        return;
      }
      state.paid = true;
      return route.fulfill({
        json: { id: receiptId, paymentStatus: "paid", paidAmount: 300000 },
      });
    }
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: user });
    return route.fulfill({ json: [] });
  });
  await page.goto("/dashboard");
  await expect(
    page.getByRole("combobox", { name: "Khoảng thời gian biểu đồ" }),
  ).toBeVisible();
  return state;
}

test("charts filter by historic year or all years, retry failures, and reuse the overview for the current year", async ({
  page,
}) => {
  const state = await setup(page);
  const filter = page.getByRole("combobox", {
    name: "Khoảng thời gian biểu đồ",
  });
  expect(state.chartRequests).toEqual([]);
  state.failChart = true;
  await filter.selectOption("2025");
  await expect(
    page.getByRole("alert").filter({ hasText: "Chưa tải được biểu đồ." }),
  ).toBeVisible();
  state.failChart = false;
  await page.getByRole("button", { name: "Tải lại biểu đồ" }).click();
  await expect(
    page.getByRole("img", { name: "Biểu đồ doanh thu năm 2025", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Tháng \d{2}\/2025: đã thu/ }),
  ).toHaveCount(12);
  await filter.selectOption("all");
  await expect(
    page.getByRole("img", {
      name: "Biểu đồ doanh thu tất cả các năm",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Năm \d{4}: đã thu/ }),
  ).toHaveCount(3);
  const requestCount = state.chartRequests.length;
  await filter.selectOption("2026");
  await expect(
    page.getByRole("img", { name: "Biểu đồ doanh thu năm 2026", exact: true }),
  ).toBeVisible();
  expect(state.chartRequests).toHaveLength(requestCount);
});

test("late chart results do not replace the newly selected year", async ({
  page,
}) => {
  const state = await setup(page);
  const filter = page.getByRole("combobox", {
    name: "Khoảng thời gian biểu đồ",
  });
  state.holdYear = "2024";
  await filter.selectOption("2024");
  await expect.poll(() => Boolean(state.heldChart)).toBe(true);
  await filter.selectOption("2025");
  await expect(
    page.getByRole("img", { name: "Biểu đồ doanh thu năm 2025", exact: true }),
  ).toBeVisible();
  await state
    .heldChart!.fulfill({ json: { year: 2024, points: [] } })
    .catch(() => undefined);
  await expect(filter).toHaveValue("2025");
  await expect(
    page.getByRole("button", { name: /^Tháng \d{2}\/2025: đã thu/ }),
  ).toHaveCount(12);
});

for (const width of [1440, 390]) {
  test(`dashboard payment confirms the remaining amount, prevents double submits and refreshes the selected chart at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1100 });
    const state = await setup(page);
    const filter = page.getByRole("combobox", {
      name: "Khoảng thời gian biểu đồ",
    });
    await filter.selectOption("all");
    await expect(
      page.getByRole("img", {
        name: "Biểu đồ doanh thu tất cả các năm",
        exact: true,
      }),
    ).toBeVisible();
    const payment = page.getByRole("button", {
      name: `Xác nhận thanh toán hóa đơn ${receiptNumber}`,
      exact: true,
    });
    await payment.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("200.000");
    expect(state.payments).toEqual([]);
    await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
    expect(state.payments).toEqual([]);
    await payment.click();
    state.holdPayment = true;
    await dialog
      .getByRole("button", { name: "Đã thu đủ", exact: true })
      .click();
    await expect.poll(() => state.payments.length).toBe(1);
    await expect(
      dialog.getByRole("button", { name: "Đã thu đủ", exact: true }),
    ).toBeDisabled();
    await page.screenshot({
      path: testInfo.outputPath("payment-confirmation.png"),
    });
    state.paid = true;
    await state.heldPayment!.fulfill({
      json: { id: receiptId, paymentStatus: "paid", paidAmount: 300000 },
    });
    await expect(dialog).toHaveCount(0);
    await expect(payment).toHaveCount(0);
    expect(state.payments).toEqual([
      { paymentStatus: "paid", paidAmount: 300000 },
    ]);
    await expect(filter).toHaveValue("all");
    await expect(
      page.getByRole("button", { name: /^Năm 2026: đã thu 300/ }),
    ).toBeVisible();
    await page
      .locator("section")
      .filter({
        has: page.getByRole("heading", {
          name: "Biểu đồ doanh thu",
          exact: true,
        }),
      })
      .last()
      .screenshot({ path: testInfo.outputPath("revenue-chart.png") });
    await page.screenshot({
      path: testInfo.outputPath("dashboard-updated.png"),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("a failed payment keeps the invoice pending and allows retrying", async ({
  page,
}) => {
  const state = await setup(page);
  state.failPayment = true;
  await page
    .getByRole("button", {
      name: `Xác nhận thanh toán hóa đơn ${receiptNumber}`,
      exact: true,
    })
    .click();
  const confirm = page
    .getByRole("dialog")
    .getByRole("button", { name: "Đã thu đủ", exact: true });
  await confirm.click();
  await expect(
    page.getByText("Chưa lưu được thanh toán.", { exact: true }),
  ).toBeVisible();
  await expect(confirm).toBeEnabled();
  expect(state.paid).toBe(false);
  state.failPayment = false;
  await confirm.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(state.paid).toBe(true);
});
