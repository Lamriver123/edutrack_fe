"use client";

import { useEffect, useRef, useState } from "react";
import {
  formatMoney,
  getErrorMessage,
} from "@/components/classes/classroom-utils";
import { schoolApi } from "@/lib/api/school";
import type {
  DashboardOverviewData,
  DashboardRevenueChartData,
} from "@/types/school";

export function YearlyRevenueChart({
  revenue,
}: {
  revenue: DashboardOverviewData["revenue"];
}) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setChartWidth] = useState(640);
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);
  const [selectedYear, setSelectedYear] = useState(String(revenue.year));
  const [attempt, setAttempt] = useState(0);
  const [request, setRequest] = useState<{
    key: string;
    data: DashboardRevenueChartData | null;
    loading: boolean;
    error: string;
  }>({ key: "", data: null, loading: false, error: "" });
  const isCurrentYear = selectedYear === String(revenue.year);
  const data: DashboardRevenueChartData | null = isCurrentYear
    ? {
        year: revenue.year,
        points: revenue.monthly.map((item) => ({
          ...item,
          period: item.month,
        })),
      }
    : request.key === selectedYear
      ? request.data
      : null;
  const pointsData = data?.points ?? [];
  const displayYear = selectedYear === "all" ? null : Number(selectedYear);
  const isLoading =
    !isCurrentYear && (request.key !== selectedYear || request.loading);
  const error =
    !isCurrentYear && request.key === selectedYear ? request.error : "";
  const years = [
    ...new Set([revenue.year, ...(revenue.availableYears ?? [])]),
  ].sort((a, b) => b - a);
  const chartWidth =
    displayYear === null
      ? Math.max(containerWidth, pointsData.length * 56 + 64)
      : containerWidth;
  const periodTitle = (period: number) =>
    displayYear === null
      ? `Năm ${period}`
      : `Tháng ${String(period).padStart(2, "0")}/${displayYear}`;

  useEffect(() => {
    if (selectedYear === String(revenue.year)) return;
    const controller = new AbortController();
    async function load() {
      setRequest({ key: selectedYear, data: null, loading: true, error: "" });
      try {
        const result = await schoolApi.getDashboardRevenue(
          selectedYear,
          controller.signal,
        );
        if (!controller.signal.aborted)
          setRequest({
            key: selectedYear,
            data: result,
            loading: false,
            error: "",
          });
      } catch (cause) {
        if (!controller.signal.aborted)
          setRequest({
            key: selectedYear,
            data: null,
            loading: false,
            error: getErrorMessage(cause),
          });
      }
    }
    void load();
    return () => controller.abort();
  }, [selectedYear, revenue, attempt]);
  const chartHeight = 250;
  const plotTop = 18;
  const plotBottom = 204;
  const plotHeight = plotBottom - plotTop;
  const left = chartWidth < 480 ? 48 : 64;
  const right = chartWidth < 480 ? 10 : 20;
  const plotWidth = chartWidth - left - right;
  const slotWidth = plotWidth / Math.max(1, pointsData.length);
  const barWidth = Math.min(34, slotWidth * 0.52);
  const maxValue = Math.max(
    0,
    ...pointsData.flatMap((item) => [item.collectedAmount, item.issuedAmount]),
  );
  const axisMax = getChartAxisMax(maxValue);
  const points = pointsData
    .map((item, index) => {
      const x = left + slotWidth * index + slotWidth / 2;
      const y = plotBottom - (item.issuedAmount / axisMax) * plotHeight;
      return `${x},${y}`;
    })
    .join(" ");
  const collectedTotal = pointsData.reduce(
    (sum, item) => sum + item.collectedAmount,
    0,
  );
  const issuedTotal = pointsData.reduce(
    (sum, item) => sum + item.issuedAmount,
    0,
  );
  const hoveredIndex = pointsData.findIndex(
    (item) => item.period === hoveredMonth,
  );
  const hoveredItem = hoveredIndex >= 0 ? pointsData[hoveredIndex] : null;
  const hoveredX =
    hoveredIndex >= 0 ? left + slotWidth * hoveredIndex + slotWidth / 2 : left;

  let tooltipLeft = hoveredX - 95; // Tooltip width is 190px, so half is 95
  if (tooltipLeft < 4) tooltipLeft = 4;
  if (tooltipLeft + 190 > chartWidth - 4) tooltipLeft = chartWidth - 190 - 4;

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const updateWidth = (width: number) => {
      setChartWidth(Math.max(300, Math.floor(width)));
    };
    updateWidth(container.getBoundingClientRect().width);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) updateWidth(entry.contentRect.width);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <section className="rounded-md border border-[#e8eaf2] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.035)] sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[18px] font-extrabold text-[var(--brand-950)]">
              Biểu đồ doanh thu
            </h2>
            <label className="w-full sm:w-auto">
              <span className="sr-only">Khoảng thời gian biểu đồ</span>
              <select
                className="h-10 w-full max-w-full rounded-md border border-[var(--neutral-200)] bg-white px-3 text-[13px] font-bold text-[var(--brand-700)] sm:w-auto"
                value={selectedYear}
                onChange={(event) => {
                  setHoveredMonth(null);
                  setSelectedYear(event.target.value);
                }}
              >
                <option value="all">Tất cả các năm</option>
                {years.map((year) => (
                  <option key={year} value={year}>
                    Năm {year}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="mt-1 text-[13px] font-medium text-[var(--neutral-500)]">
            So sánh số tiền thực thu và giá trị hóa đơn đã xuất{" "}
            {displayYear === null ? "theo năm" : "theo tháng"}
          </p>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-[13px] font-bold text-[var(--neutral-600)]">
          <span className="inline-flex items-center gap-2">
            <span className="size-2 rounded-full bg-emerald-500" />
            Đã thu {data ? formatCompactMoney(collectedTotal) : "—"}
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-0.5 w-3 bg-[var(--brand-500)]" />
            Đã xuất {data ? formatCompactMoney(issuedTotal) : "—"}
          </span>
        </div>
      </div>

      <div
        className="relative mt-4 min-w-0 overflow-x-auto"
        onMouseLeave={() => setHoveredMonth(null)}
        ref={chartContainerRef}
      >
        {isLoading ? (
          <p
            className="grid h-[250px] place-items-center text-sm text-[var(--neutral-500)]"
            role="status"
          >
            Đang tải biểu đồ...
          </p>
        ) : error ? (
          <div className="grid min-h-[160px] place-content-center gap-3 text-center">
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
            <button
              className="rounded-md border border-[var(--neutral-200)] px-4 py-2 font-semibold"
              onClick={() => setAttempt((value) => value + 1)}
              type="button"
            >
              Tải lại biểu đồ
            </button>
          </div>
        ) : !pointsData.length ? (
          <p className="grid min-h-[160px] place-items-center text-sm text-[var(--neutral-500)]">
            Chưa có doanh thu trong khoảng thời gian này.
          </p>
        ) : (
          <>
            {hoveredItem ? (
              <div
                className="pointer-events-none absolute top-2 z-10 w-[190px] rounded-md border border-white/10 bg-[#111827] p-3 text-white shadow-[0_14px_32px_rgba(15,23,42,0.3)]"
                style={{ left: tooltipLeft }}
              >
                <p className="text-[13px] font-extrabold">
                  {periodTitle(hoveredItem.period)}
                </p>
                <div className="my-2 h-px bg-white/10" />
                <div className="grid gap-1.5 text-[12px] font-semibold">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-emerald-300">
                      <span className="size-2 rounded-full bg-emerald-400" />
                      Đã thu
                    </span>
                    <strong>{formatMoney(hoveredItem.collectedAmount)}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-indigo-300">
                      <span className="size-2 rounded-full bg-indigo-400" />
                      Đã xuất
                    </span>
                    <strong>{formatMoney(hoveredItem.issuedAmount)}</strong>
                  </div>
                </div>
              </div>
            ) : null}
            <svg
              aria-label={
                displayYear === null
                  ? "Biểu đồ doanh thu tất cả các năm"
                  : `Biểu đồ doanh thu năm ${displayYear}`
              }
              className="block h-[250px] w-full"
              style={{ width: displayYear === null ? chartWidth : "100%" }}
              preserveAspectRatio="none"
              role="img"
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            >
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = plotBottom - ratio * plotHeight;
                return (
                  <g key={ratio}>
                    <line
                      stroke="#e5e7eb"
                      strokeDasharray={ratio === 0 ? undefined : "4 5"}
                      x1={left}
                      x2={chartWidth - right}
                      y1={y}
                      y2={y}
                    />
                    <text
                      fill="#737373"
                      fontSize="12"
                      fontWeight="600"
                      textAnchor="end"
                      x={left - 10}
                      y={y + 4}
                    >
                      {formatAxisMoney(axisMax * ratio)}
                    </text>
                  </g>
                );
              })}

              {hoveredIndex >= 0 ? (
                <g aria-hidden="true">
                  <rect
                    fill="rgba(99, 102, 241, 0.055)"
                    height={plotHeight}
                    rx="4"
                    width={slotWidth}
                    x={left + slotWidth * hoveredIndex}
                    y={plotTop}
                  />
                  <line
                    stroke="rgba(99, 102, 241, 0.42)"
                    strokeDasharray="3 4"
                    x1={hoveredX}
                    x2={hoveredX}
                    y1={plotTop}
                    y2={plotBottom}
                  />
                </g>
              ) : null}

              {pointsData.map((item, index) => {
                const x = left + slotWidth * index + slotWidth / 2;
                const barHeight = (item.collectedAmount / axisMax) * plotHeight;
                return (
                  <g key={item.period}>
                    <rect
                      fill="#10b981"
                      height={barHeight}
                      rx="4"
                      width={barWidth}
                      x={x - barWidth / 2}
                      y={plotBottom - barHeight}
                    >
                      <title>{`${periodTitle(item.period)}: Đã thu ${formatMoney(item.collectedAmount)}`}</title>
                    </rect>
                    <text
                      fill="#525252"
                      fontSize="12"
                      fontWeight="700"
                      textAnchor="middle"
                      x={x}
                      y={plotBottom + 26}
                    >
                      {displayYear === null ? item.period : `T${item.period}`}
                    </text>
                  </g>
                );
              })}

              <polyline
                fill="none"
                points={points}
                stroke="var(--brand-500)"
                strokeLinejoin="round"
                strokeWidth="3"
              />
              {pointsData.map((item, index) => {
                const x = left + slotWidth * index + slotWidth / 2;
                const y =
                  plotBottom - (item.issuedAmount / axisMax) * plotHeight;
                return (
                  <circle
                    cx={x}
                    cy={y}
                    fill="white"
                    key={item.period}
                    r="4"
                    stroke="var(--brand-600)"
                    strokeWidth="3"
                  >
                    <title>{`${periodTitle(item.period)}: Đã xuất ${formatMoney(item.issuedAmount)}`}</title>
                  </circle>
                );
              })}

              {pointsData.map((item, index) => (
                <rect
                  aria-label={`${periodTitle(item.period)}: đã thu ${formatMoney(item.collectedAmount)}, đã xuất ${formatMoney(item.issuedAmount)}`}
                  fill="transparent"
                  height={plotHeight + 28}
                  key={item.period}
                  onBlur={() => setHoveredMonth(null)}
                  onFocus={() => setHoveredMonth(item.period)}
                  onMouseEnter={() => setHoveredMonth(item.period)}
                  role="button"
                  tabIndex={0}
                  width={slotWidth}
                  x={left + slotWidth * index}
                  y={plotTop}
                />
              ))}
            </svg>
          </>
        )}
      </div>
    </section>
  );
}

function getChartAxisMax(value: number) {
  if (value <= 0) return 1_000_000;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const rounded =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return rounded * magnitude;
}

function formatAxisMoney(value: number) {
  if (value === 0) return "0";
  if (value >= 1_000_000_000) {
    return `${trimDecimal(value / 1_000_000_000)} tỷ`;
  }
  if (value >= 1_000_000) {
    return `${trimDecimal(value / 1_000_000)} tr`;
  }
  if (value >= 1_000) {
    return `${trimDecimal(value / 1_000)} k`;
  }
  return Math.round(value).toLocaleString("vi-VN");
}

function formatCompactMoney(value: number) {
  return `${formatAxisMoney(value)} VNĐ`;
}

function trimDecimal(value: number) {
  return value.toLocaleString("vi-VN", {
    maximumFractionDigits: 1,
  });
}
