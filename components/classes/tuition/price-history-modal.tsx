"use client";

import { Coins, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { schoolApi } from "@/lib/api/school";
import type { Classroom, ClassPriceHistoryEntry } from "@/types/school";
import {
  ConfirmDialog,
  EmptyState,
  InlineLoading,
  Modal,
  SecondaryAction,
} from "../classroom-ui";
import {
  formatMoney,
  getErrorMessage,
  toVietnamDateInputValue,
} from "../classroom-utils";
import { formatDateInput } from "./receipt-dialogs";

export function PriceHistoryModal({
  classId,
  className,
  onClose,
  onDeleted,
}: {
  classId: string;
  className: string;
  onClose: () => void;
  onDeleted: (classroom: Classroom) => void;
}) {
  const [versions, setVersions] = useState<ClassPriceHistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [versionToDelete, setVersionToDelete] =
    useState<ClassPriceHistoryEntry | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  async function deleteVersion() {
    if (!versionToDelete?.id || isDeleting) return;
    setIsDeleting(true);
    setDeleteError("");
    try {
      const updatedClass = await schoolApi.deleteClassPriceVersion(
        classId,
        versionToDelete.id,
      );
      setVersions((current) =>
        current.filter((version) => version.id !== versionToDelete.id),
      );
      setVersionToDelete(null);
      onDeleted(updatedClass);
    } catch (cause) {
      setDeleteError(getErrorMessage(cause));
      setVersionToDelete(null);
    } finally {
      setIsDeleting(false);
    }
  }

  useEffect(() => {
    let active = true;
    schoolApi
      .getClassPriceHistory(classId)
      .then((data) => {
        if (active) setVersions(data);
      })
      .catch((cause: unknown) => {
        if (active) setError(getErrorMessage(cause));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [classId, attempt]);

  return (
    <>
      <Modal
        onClose={isDeleting ? () => undefined : onClose}
        title="Lịch sử học phí"
      >
        <div className="grid min-w-0 gap-4">
          <p className="text-[14px] font-semibold text-[var(--neutral-600)]">
            Mức giá theo ngày áp dụng của lớp {className}.
          </p>
          <p className="text-[13px] leading-5 text-[var(--neutral-500)]">
            Bạn có thể xóa mức giá nhập sai rồi cập nhật lại. Giá ban đầu được
            giữ để tính học phí.
          </p>
          {deleteError ? (
            <p className="text-[14px] text-red-600" role="alert">
              {deleteError}
            </p>
          ) : null}
          {isLoading ? (
            <InlineLoading text="Đang tải lịch sử học phí..." />
          ) : error ? (
            <div className="grid gap-3">
              <p className="text-[14px] text-red-600" role="alert">
                {error}
              </p>
              <SecondaryAction
                icon={<RefreshCw size={16} />}
                onClick={() => {
                  setError("");
                  setIsLoading(true);
                  setAttempt((value) => value + 1);
                }}
                type="button"
              >
                Thử lại
              </SecondaryAction>
            </div>
          ) : versions.length ? (
            <div className="grid gap-3">
              {versions.map((version, index) => (
                <article
                  className="grid min-w-0 grid-cols-2 gap-3 rounded-lg border border-[var(--neutral-200)] bg-[var(--neutral-50)] p-4 sm:grid-cols-3"
                  key={version.id ?? `initial-${index}`}
                >
                  <div className="col-span-2 min-w-0 sm:col-span-1">
                    <p className="text-[13px] font-semibold text-[var(--neutral-500)]">
                      Ngày áp dụng
                    </p>
                    <strong className="text-[14px] text-[var(--neutral-800)]">
                      {version.effectiveFrom
                        ? formatDateInput(
                            toVietnamDateInputValue(version.effectiveFrom),
                          )
                        : "Giá ban đầu"}
                    </strong>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--neutral-500)]">
                      Buổi thường
                    </p>
                    <strong className="text-[14px] text-[var(--brand-800)]">
                      {formatMoney(version.regularPrice)}
                    </strong>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--neutral-500)]">
                      Học kèm 1:1
                    </p>
                    <strong className="text-[14px] text-cyan-800">
                      {formatMoney(version.makeupPrice)}
                    </strong>
                  </div>
                  <div className="col-span-2 flex justify-end border-t border-[var(--neutral-200)] pt-3 sm:col-span-3">
                    {version.id &&
                    version.effectiveFrom &&
                    index < versions.length - 1 ? (
                      <button
                        aria-label={`Xóa mức giá áp dụng từ ${formatDateInput(toVietnamDateInputValue(version.effectiveFrom))}`}
                        className="inline-flex min-h-10 items-center gap-2 rounded-md px-3 text-[13px] font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                        disabled={isDeleting}
                        onClick={() => {
                          setDeleteError("");
                          setVersionToDelete(version);
                        }}
                        type="button"
                      >
                        <Trash2 size={15} />
                        Xóa
                      </button>
                    ) : (
                      <span className="text-[12px] font-semibold text-[var(--neutral-500)]">
                        Giá ban đầu
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<Coins size={24} />}
              title="Chưa có lịch sử học phí"
              text="Các mức giá sẽ hiển thị tại đây khi được lưu."
            />
          )}
        </div>
      </Modal>
      {versionToDelete ? (
        <ConfirmDialog
          confirmText="Xóa mức giá"
          description={`Xóa mức giá áp dụng từ ${formatDateInput(toVietnamDateInputValue(versionToDelete.effectiveFrom))} (buổi thường ${formatMoney(versionToDelete.regularPrice)}, học kèm 1:1 ${formatMoney(versionToDelete.makeupPrice)})? Hệ thống sẽ dùng mức giá còn lại theo ngày học. Học phí đã ghi nhận và hóa đơn đã phát hành được giữ nguyên.`}
          isLoading={isDeleting}
          onCancel={() => setVersionToDelete(null)}
          onConfirm={() => void deleteVersion()}
          title="Xác nhận xóa mức học phí"
          tone="danger"
        />
      ) : null}
    </>
  );
}
