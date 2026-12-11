import { expect, test, type Page, type Route } from "@playwright/test";

const classId = "6a9c3a55b1285e2c15bbc741";
const receiptId = "6a9c3a55b1285e2c15bbc742";
const user = {
  id: "teacher",
  fullName: "PDF Teacher",
  email: "pdf@example.test",
  role: "teacher",
  isEmailVerified: true,
};

function makePdf() {
  const content = "BT /F1 18 Tf 50 700 Td (Issued invoice PDF) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let output = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(output));
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(output);
  output += "xref\n0 6\n0000000000 65535 f \n";
  output += offsets
    .slice(1)
    .map((offset) => String(offset).padStart(10, "0") + " 00000 n \n")
    .join("");
  output +=
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  return Buffer.from(output);
}

async function setup(
  page: Page,
  onPdf: (route: Route) => void | Promise<void>,
) {
  const classroom = {
    id: classId,
    teacherId: user.id,
    name: "PDF Class",
    imageUrl: "/logo.png",
    colorIndex: 0,
    regularPrice: 150000,
    makeupPrice: 180000,
    status: "active",
    studentCount: 0,
    latestFixedSchedule: null,
    students: [],
  };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/refresh")
      return route.fulfill({ json: { accessToken: "pdf-test-token", user } });
    if (path === "/api/auth/me") return route.fulfill({ json: user });
    if (path === `/api/classes/${classId}`)
      return route.fulfill({ json: classroom });
    if (path === `/api/receipts/${receiptId}/download`) return onPdf(route);
    if (path.endsWith("/billing/overview"))
      return route.fulfill({
        json: {
          classId,
          students: [],
          totals: { unbilledLessonCount: 0, readyToIssueCount: 0 },
        },
      });
    if (path === "/api/receipts")
      return route.fulfill({
        json: [
          {
            id: receiptId,
            receiptNumber: "INV-PDF-001",
            classId,
            studentName: "PDF Student",
            periodStart: "2026-12-01",
            periodEnd: "2026-12-10",
            issuedAt: "2026-12-10",
            lessonCount: 1,
            totalAmount: 150000,
            paidAmount: 0,
            paymentStatus: "unpaid",
            pdfStatus: "generated",
          },
        ],
      });
    return route.fulfill({ json: [] });
  });
  await page.goto(`/classes/${classId}`);
  await page.getByRole("button", { name: "Học phí", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Xem PDF", exact: true }),
  ).toBeEnabled();
}

async function openPdf(page: Page) {
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: "Xem PDF", exact: true }).click(),
  ]);
  return popup;
}

test("an issued PDF shows loading content immediately instead of a blank tab", async ({
  page,
}) => {
  let pending: Route | undefined;
  await setup(page, (route) => {
    pending = route;
  });
  const popup = await openPdf(page);
  await expect(
    popup.getByRole("heading", { name: "Đang tải PDF hóa đơn…" }),
  ).toBeVisible();
  await expect.poll(() => Boolean(pending)).toBe(true);
  await pending!.fulfill({ contentType: "application/pdf", body: makePdf() });
  await expect(popup).toHaveURL(/^blob:/);
});

test("an invalid PDF shows an error and can retry in the same tab", async ({
  page,
}) => {
  let attempts = 0;
  await setup(page, (route) => {
    attempts += 1;
    return route.fulfill(
      attempts === 1
        ? { contentType: "text/html", body: "<html>File unavailable</html>" }
        : { contentType: "application/pdf", body: makePdf() },
    );
  });
  const popup = await openPdf(page);
  await expect(
    popup.getByRole("heading", { name: "Không thể mở PDF" }),
  ).toBeVisible();
  await expect(popup.getByRole("alert")).toContainText("không phải PDF hợp lệ");
  await popup.getByRole("button", { name: "Thử tải lại PDF" }).click();
  await expect(popup).toHaveURL(/^blob:/);
  expect(attempts).toBe(2);
});

test("a stalled PDF is cancellable, shows a timeout error and can retry", async ({
  page,
}) => {
  await page.clock.install();
  let attempts = 0;
  await setup(page, async (route) => {
    attempts += 1;
    if (attempts === 1) return;
    await route.fulfill({ contentType: "application/pdf", body: makePdf() });
  });
  const popup = await openPdf(page);
  await expect(
    popup.getByRole("heading", { name: "Đang tải PDF hóa đơn…" }),
  ).toBeVisible();
  await expect.poll(() => attempts).toBe(1);
  await page.clock.fastForward(46_000);
  await expect(
    popup.getByRole("heading", { name: "Không thể mở PDF" }),
  ).toBeVisible();
  await expect(popup.getByRole("alert")).toContainText("quá lâu");
  await popup.getByRole("button", { name: "Thử tải lại PDF" }).click();
  await expect(popup).toHaveURL(/^blob:/);
  expect(attempts).toBe(2);
});
