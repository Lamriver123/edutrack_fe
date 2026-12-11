import { expect, test, type Page, type Route } from "@playwright/test";

const user = {
  id: "session-teacher",
  fullName: "Giáo viên kiểm thử phiên",
  email: "session@example.test",
  role: "teacher",
  isEmailVerified: true,
  hasPaymentQr: false,
};

const expiredAccessToken = `header.${Buffer.from(
  JSON.stringify({ sub: user.id, exp: 1 }),
).toString("base64url")}.signature`;

const restoredAccessToken = `header.${Buffer.from(
  JSON.stringify({ sub: user.id, exp: 4102444800 }),
).toString("base64url")}.signature`;

const dashboardOverview = {
  generatedAt: "2026-09-27T00:00:00.000Z",
  today: "2026-09-27",
  stats: {
    activeClassCount: 0,
    activeStudentCount: 0,
    todaySessionCount: 0,
    unreadNotificationCount: 0,
    pendingPaymentCount: 0,
  },
  revenue: {
    year: 2026,
    monthly: [],
    currentMonth: {
      issuedAmount: 0,
      paidAmount: 0,
      outstandingAmount: 0,
      paidReceiptCount: 0,
      pendingReceiptCount: 0,
      receiptCount: 0,
    },
    collectedThisMonth: 0,
    overall: {
      issuedAmount: 0,
      paidAmount: 0,
      outstandingAmount: 0,
      paidReceiptCount: 0,
      pendingReceiptCount: 0,
      receiptCount: 0,
    },
  },
  todayLessons: [],
  pendingPayments: [],
};

async function seedSession(page: Page, accessToken = "stored-access-token") {
  await page.addInitScript(
    ({ accessToken, user }) => {
      window.localStorage.setItem("edutrack.accessToken", accessToken);
      window.localStorage.setItem("edutrack.user", JSON.stringify(user));
    },
    { accessToken, user },
  );
}

async function fulfillDashboard(route: Route) {
  await route.fulfill({ json: dashboardOverview });
}

test("a valid matching cached session opens without waiting for auth requests", async ({
  page,
}) => {
  await seedSession(page, restoredAccessToken);
  const authRequests: string[] = [];
  let dataRequested = false;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/api/auth/")) {
      authRequests.push(path);
      return; // Any unnecessary auth request would stall the old bootstrap.
    }
    if (path === "/api/dashboard/overview") {
      dataRequested = true;
      return fulfillDashboard(route);
    }
    return route.fulfill({ json: { message: "OK" } });
  });
  await page.goto("/dashboard");
  await expect(page.getByText(user.fullName).first()).toBeVisible();
  await expect.poll(() => dataRequested).toBe(true);
  expect(authRequests).toEqual([]);
  await expect(page.getByText("Đang tải không gian làm việc...")).toHaveCount(
    0,
  );
});

test("an expired cached session opens the shell while one shared refresh unlocks data", async ({
  page,
}) => {
  await seedSession(page, expiredAccessToken);
  let refreshRoute: Route | undefined;
  let refreshCount = 0;
  let profileCount = 0;
  const dataTokens: string[] = [];
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/refresh") {
      refreshCount += 1;
      refreshRoute = route;
      return;
    }
    if (path === "/api/auth/me") {
      profileCount += 1;
      return route.fulfill({ json: user });
    }
    if (path === "/api/dashboard/overview") {
      dataTokens.push(route.request().headers().authorization);
      return fulfillDashboard(route);
    }
    return route.fulfill({ json: { message: "OK" } });
  });
  await page.goto("/dashboard");
  await expect(page.getByText(user.fullName).first()).toBeVisible();
  await expect.poll(() => Boolean(refreshRoute)).toBe(true);
  expect(refreshCount).toBe(1);
  expect(dataTokens).toEqual([]);
  await refreshRoute!.fulfill({
    json: { accessToken: restoredAccessToken, user },
  });
  await expect.poll(() => dataTokens.length).toBeGreaterThan(0);
  expect(
    dataTokens.every((token) => token === `Bearer ${restoredAccessToken}`),
  ).toBe(true);
  expect(refreshCount).toBe(1);
  expect(profileCount).toBe(0);
});

test("a cached profile for another token identity is not shown while validating", async ({
  page,
}) => {
  const otherToken = `header.${Buffer.from(JSON.stringify({ sub: "other-teacher", exp: 4102444800 })).toString("base64url")}.signature`;
  await seedSession(page, otherToken);
  let profileRoute: Route | undefined;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me") {
      profileRoute = route;
      return;
    }
    if (path === "/api/dashboard/overview") return fulfillDashboard(route);
    return route.fulfill({ json: { message: "OK" } });
  });
  await page.goto("/dashboard");
  await expect.poll(() => Boolean(profileRoute)).toBe(true);
  await expect(page.getByText(user.fullName).first()).toHaveCount(0);
  await profileRoute!.fulfill({
    json: { ...user, id: "other-teacher", fullName: "Giáo viên khác" },
  });
  await expect(page.getByText("Giáo viên khác").first()).toBeVisible();
});

test("a stalled refresh times out and can be retried without losing the stored token", async ({
  page,
}) => {
  await page.clock.install();
  await page.addInitScript(
    (token) => localStorage.setItem("edutrack.accessToken", token),
    expiredAccessToken,
  );
  let refreshCount = 0;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/refresh") {
      refreshCount += 1;
      if (refreshCount === 1) return;
      return route.fulfill({
        json: { accessToken: restoredAccessToken, user },
      });
    }
    if (path === "/api/auth/me") return route.fulfill({ json: user });
    if (path === "/api/dashboard/overview") return fulfillDashboard(route);
    return route.fulfill({ json: { message: "OK" } });
  });
  await page.goto("/dashboard");
  await expect.poll(() => refreshCount).toBe(1);
  await page.clock.fastForward(31_000);
  await expect(
    page.getByRole("heading", { name: "Chưa thể khôi phục phiên đăng nhập" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("edutrack.accessToken")),
  ).toBe(expiredAccessToken);
  await page.getByRole("button", { name: "Thử kết nối lại" }).click();
  await expect(page.getByText(user.fullName).first()).toBeVisible();
  expect(refreshCount).toBe(2);
  expect(
    await page.evaluate(() => localStorage.getItem("edutrack.accessToken")),
  ).toBe(restoredAccessToken);
});

test("a stalled profile request falls back to the stored user without signing out", async ({
  page,
}) => {
  await page.clock.install();
  await seedSession(page);
  let profileRequested = false;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me") {
      profileRequested = true;
      return;
    }
    if (path === "/api/dashboard/overview") return fulfillDashboard(route);
    return route.fulfill({ json: { message: "OK" } });
  });
  await page.goto("/dashboard");
  await expect.poll(() => profileRequested).toBe(true);
  await page.clock.fastForward(31_000);
  await expect(page.getByText(user.fullName).first()).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(
    await page.evaluate(() => localStorage.getItem("edutrack.accessToken")),
  ).toBe("stored-access-token");
});

test("a held refresh lock times out without bypassing it and can recover", async ({
  context,
  page,
}) => {
  const holder = await context.newPage();
  await holder.goto("/offline");
  await holder.evaluate(() => {
    void navigator.locks.request("edutrack-auth-refresh", () => {
      localStorage.setItem("session-test.lock-held", "true");
      return new Promise(() => undefined);
    });
  });
  await expect
    .poll(() =>
      holder.evaluate(() => localStorage.getItem("session-test.lock-held")),
    )
    .toBe("true");
  await page.clock.install();
  let refreshCount = 0;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/refresh") {
      refreshCount += 1;
      return route.fulfill({
        json: { accessToken: restoredAccessToken, user },
      });
    }
    if (path === "/api/auth/me") return route.fulfill({ json: user });
    if (path === "/api/dashboard/overview") return fulfillDashboard(route);
    return route.fulfill({ json: { message: "OK" } });
  });
  await page.goto("/dashboard");
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await navigator.locks.query()).pending?.length ?? 0,
      ),
    )
    .toBeGreaterThan(0);
  await page.clock.fastForward(31_000);
  await expect(
    page.getByRole("heading", { name: "Chưa thể khôi phục phiên đăng nhập" }),
  ).toBeVisible();
  expect(refreshCount).toBe(0);
  await holder.close();
  await page.getByRole("button", { name: "Thử kết nối lại" }).click();
  await expect(page.getByText(user.fullName).first()).toBeVisible();
  expect(refreshCount).toBe(1);
});

test("a late refresh body cannot overwrite the recovered session", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  await page.addInitScript(
    ({ token, user }) => {
      localStorage.setItem("edutrack.accessToken", token);
      const state = window as typeof window & {
        releaseLateRefresh?: () => void;
        lateRefreshFinished?: boolean;
      };
      const originalFetch = window.fetch.bind(window);
      let intercepted = false;
      window.fetch = async (...args) => {
        if (String(args[0]).endsWith("/api/auth/refresh") && !intercepted) {
          intercepted = true;
          const response = new Response("", { status: 200 });
          // A successful response with a stalled body ignores abort on purpose.
          response.json = () =>
            new Promise((resolve) => {
              state.releaseLateRefresh = () => {
                resolve({ accessToken: "late-access-token", user });
                state.lateRefreshFinished = true;
              };
            });
          return response;
        }
        return originalFetch(...args);
      };
    },
    { token: expiredAccessToken, user },
  );
  let refreshCount = 0;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/refresh") {
      refreshCount += 1;
      return route.fulfill({
        json: { accessToken: restoredAccessToken, user },
      });
    }
    if (path === "/api/auth/me") return route.fulfill({ json: user });
    if (path === "/api/dashboard/overview") return fulfillDashboard(route);
    return route.fulfill({ json: { message: "OK" } });
  });
  await page.goto("/dashboard");
  await page.waitForFunction(() =>
    Boolean(
      (window as typeof window & { releaseLateRefresh?: () => void })
        .releaseLateRefresh,
    ),
  );
  await page.clock.fastForward(31_000);
  await expect(
    page.getByRole("heading", { name: "Chưa thể khôi phục phiên đăng nhập" }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("session-retry-mobile.png"),
  });
  await page.getByRole("button", { name: "Thử kết nối lại" }).click();
  await expect(
    page.getByRole("heading", { name: "Bảng điều khiển", exact: true }),
  ).toBeVisible();
  expect(refreshCount).toBe(1);
  await page.evaluate(() =>
    (
      window as typeof window & { releaseLateRefresh: () => void }
    ).releaseLateRefresh(),
  );
  await page.waitForFunction(
    () =>
      (window as typeof window & { lateRefreshFinished?: boolean })
        .lateRefreshFinished,
  );
  expect(
    await page.evaluate(() => localStorage.getItem("edutrack.accessToken")),
  ).toBe(restoredAccessToken);
});

test("an expired refresh session clears old credentials and returns to login", async ({
  page,
}) => {
  await seedSession(page, expiredAccessToken);
  let refreshCount = 0;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/refresh") {
      refreshCount += 1;
      return route.fulfill({
        status: 401,
        json: { message: "Phiên đăng nhập đã hết hạn." },
      });
    }
    return route.fulfill({ json: { message: "OK" } });
  });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("heading", { name: "Đăng nhập hệ thống" }),
  ).toBeVisible();
  expect(refreshCount).toBe(1);
  expect(
    await page.evaluate(() => localStorage.getItem("edutrack.accessToken")),
  ).toBeNull();
  expect(
    await page.evaluate(() => localStorage.getItem("edutrack.user")),
  ).toBeNull();
});

test("reopening the installed app restores the stored session from the root URL", async ({
  context,
  page,
}) => {
  const requests: URL[] = [];

  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    requests.push(url);

    if (url.pathname === "/api/auth/me") {
      return route.fulfill({ json: user });
    }

    if (url.pathname === "/api/dashboard/overview") {
      return fulfillDashboard(route);
    }

    return route.fulfill({ json: { message: "OK" } });
  });

  await page.goto("/offline");
  await page.evaluate(
    ({ accessToken, user }) => {
      window.localStorage.setItem("edutrack.accessToken", accessToken);
      window.localStorage.setItem("edutrack.user", JSON.stringify(user));
    },
    { accessToken: "stored-access-token", user },
  );
  await page.close();

  const reopenedPage = await context.newPage();
  await reopenedPage.goto("/");

  await expect(reopenedPage).toHaveURL(/\/dashboard$/);
  await expect(reopenedPage.getByText(user.fullName).first()).toBeVisible();

  const authRequest = requests.find(
    (request) => request.pathname === "/api/auth/me",
  );
  const dataRequest = requests.find(
    (request) => request.pathname === "/api/dashboard/overview",
  );

  expect(authRequest?.origin).toBe(new URL(reopenedPage.url()).origin);
  expect(dataRequest?.origin).not.toBe(new URL(reopenedPage.url()).origin);
});

test("an expired access token uses one same-origin refresh and persists the rotated token", async ({
  page,
}) => {
  await seedSession(page, "expired-access-token");
  let refreshCount = 0;
  const authOrigins: string[] = [];

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.pathname.startsWith("/api/auth/")) {
      authOrigins.push(url.origin);
    }

    if (url.pathname === "/api/auth/me") {
      return route.fulfill({
        status:
          request.headers().authorization === "Bearer renewed-access-token"
            ? 200
            : 401,
        json:
          request.headers().authorization === "Bearer renewed-access-token"
            ? user
            : { message: "Access token expired" },
      });
    }

    if (url.pathname === "/api/auth/refresh") {
      refreshCount += 1;
      return route.fulfill({
        json: { accessToken: "renewed-access-token", user },
      });
    }

    if (url.pathname === "/api/dashboard/overview") {
      return fulfillDashboard(route);
    }

    return route.fulfill({ json: { message: "OK" } });
  });

  await page.goto("/dashboard");

  await expect(page.getByText(user.fullName).first()).toBeVisible();
  expect(refreshCount).toBe(1);
  expect(new Set(authOrigins)).toEqual(new Set([new URL(page.url()).origin]));
  await expect
    .poll(() =>
      page.evaluate(() => window.localStorage.getItem("edutrack.accessToken")),
    )
    .toBe("renewed-access-token");
});

test("a temporary backend failure does not erase a locally stored session", async ({
  page,
}) => {
  await seedSession(page);

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());

    if (url.pathname === "/api/auth/me") {
      return route.fulfill({
        status: 503,
        json: { message: "Backend is starting" },
      });
    }

    if (url.pathname === "/api/dashboard/overview") {
      return route.fulfill({
        status: 503,
        json: { message: "Backend is starting" },
      });
    }

    return route.fulfill({ json: { message: "OK" } });
  });

  await page.goto("/dashboard");

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText(user.fullName).first()).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.localStorage.getItem("edutrack.accessToken"),
    ),
  ).toBe("stored-access-token");
});

test("a device without a session is sent to login", async ({ page }) => {
  await page.route("**/api/auth/refresh", (route) =>
    route.fulfill({
      status: 401,
      json: { message: "Phiên đăng nhập đã hết hạn." },
    }),
  );

  await page.goto("/");

  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("heading", { name: "Đăng nhập hệ thống" }),
  ).toBeVisible();
});

test("the login route shows the form immediately without an access token", async ({
  baseURL,
  context,
  page,
}) => {
  const frontendUrl = new URL(baseURL ?? "http://localhost:3000");
  await context.addCookies([
    {
      name: "edutrack_refresh_token",
      value: "test-refresh-cookie",
      domain: frontendUrl.hostname,
      path: "/api/auth",
      httpOnly: true,
      secure: frontendUrl.protocol === "https:",
      sameSite: frontendUrl.protocol === "https:" ? "None" : "Lax",
    },
  ]);
  let refreshCount = 0;

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.pathname === "/api/auth/refresh") {
      refreshCount += 1;
      return route.fulfill({
        json: { accessToken: "cookie-restored-token", user },
      });
    }

    if (url.pathname === "/api/auth/me") {
      return route.fulfill({ json: user });
    }

    if (url.pathname === "/api/dashboard/overview") {
      return fulfillDashboard(route);
    }

    return route.fulfill({ json: { message: "OK" } });
  });

  await page.goto("/login");

  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("heading", { name: "Đăng nhập hệ thống" }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Đang khôi phục phiên" }),
  ).toHaveCount(0);
  expect(refreshCount).toBe(0);
  expect(
    await page.evaluate(() =>
      window.localStorage.getItem("edutrack.accessToken"),
    ),
  ).toBeNull();
});

test("the dashboard route still restores a valid refresh-cookie session", async ({
  baseURL,
  context,
  page,
}) => {
  const frontendUrl = new URL(baseURL ?? "http://localhost:3000");
  await context.addCookies([
    {
      name: "edutrack_refresh_token",
      value: "test-refresh-cookie",
      domain: frontendUrl.hostname,
      path: "/api/auth",
      httpOnly: true,
      secure: frontendUrl.protocol === "https:",
      sameSite: frontendUrl.protocol === "https:" ? "None" : "Lax",
    },
  ]);
  let refreshCookieHeader = "";

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.pathname === "/api/auth/refresh") {
      refreshCookieHeader = request.headers().cookie ?? "";
      return route.fulfill({
        json: { accessToken: "cookie-restored-token", user },
      });
    }

    if (url.pathname === "/api/auth/me") {
      return route.fulfill({ json: user });
    }

    if (url.pathname === "/api/dashboard/overview") {
      return fulfillDashboard(route);
    }

    return route.fulfill({ json: { message: "OK" } });
  });

  await page.goto("/dashboard");

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText(user.fullName).first()).toBeVisible();
  expect(refreshCookieHeader).toContain(
    "edutrack_refresh_token=test-refresh-cookie",
  );
  expect(
    await page.evaluate(() =>
      window.localStorage.getItem("edutrack.accessToken"),
    ),
  ).toBe("cookie-restored-token");
});
