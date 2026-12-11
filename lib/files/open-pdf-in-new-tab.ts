type PdfBlobResponse = {
  blob: Blob;
};

export async function openPdfInNewTab(
  loadPdf: (signal: AbortSignal) => Promise<PdfBlobResponse>,
) {
  const viewer = window.open("about:blank", "_blank");

  if (!viewer) {
    throw new Error(
      "Trình duyệt đã chặn tab xem PDF. Vui lòng cho phép mở cửa sổ bật lên.",
    );
  }

  viewer.opener = null;

  async function attempt() {
    if (viewer!.closed) return;
    showPdfStatus(
      viewer!,
      "Đang tải PDF hóa đơn…",
      "Vui lòng chờ trong khi tải file hóa đơn.",
    );
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closeTimer: ReturnType<typeof setInterval> | undefined;
    const interrupted = new Promise<never>((_resolve, reject) => {
      const cancel = (error: Error) => {
        reject(error);
        controller.abort(error);
      };
      timer = setTimeout(
        () => cancel(new Error("Tải PDF quá lâu. Vui lòng thử lại.")),
        45_000,
      );
      closeTimer = setInterval(() => {
        if (viewer!.closed) cancel(new Error("Tab xem PDF đã được đóng."));
      }, 500);
    });
    try {
      await Promise.race([
        (async () => {
          const download = await loadPdf(controller.signal);
          controller.signal.throwIfAborted();
          const signature = await download.blob.slice(0, 5).text();
          controller.signal.throwIfAborted();
          if (signature !== "%PDF-") {
            throw new Error(
              "File hóa đơn không phải PDF hợp lệ. Vui lòng thử tạo lại PDF.",
            );
          }
          if (viewer!.closed) return;
          const pdfBlob =
            download.blob.type === "application/pdf"
              ? download.blob
              : new Blob([download.blob], { type: "application/pdf" });
          const objectUrl = URL.createObjectURL(pdfBlob);
          viewer!.location.replace(objectUrl);
          setTimeout(() => URL.revokeObjectURL(objectUrl), 5 * 60 * 1000);
        })(),
        interrupted,
      ]);
    } catch (error) {
      if (viewer!.closed) return;
      const message =
        error instanceof Error ? error.message : "Không thể tải PDF hóa đơn.";
      showPdfStatus(viewer!, "Không thể mở PDF", message, () => {
        void attempt().catch(() => undefined);
      });
      throw error;
    } finally {
      clearTimeout(timer);
      clearInterval(closeTimer);
    }
  }
  return attempt();
}

function showPdfStatus(
  viewer: Window,
  title: string,
  message: string,
  retry?: () => void,
) {
  const document = viewer.document;
  document.open();
  document.write(
    `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PDF hóa đơn</title><style>body{margin:0;background:#f7f8fc;color:#172554;font:16px/1.6 system-ui,sans-serif;min-height:100vh;display:grid;place-items:center}main{box-sizing:border-box;max-width:480px;margin:20px;padding:28px;background:white;border:1px solid #e2e8f0;border-radius:12px;text-align:center;box-shadow:0 10px 30px #0f172a10}h1{font-size:21px;margin:0 0 12px}p{color:#475569}button{border:0;border-radius:8px;padding:12px 20px;background:#4f46e5;color:white;font:600 15px system-ui;cursor:pointer}</style></head><body><main><h1></h1><p></p></main></body></html>`,
  );
  document.close();
  document.title = title;
  const main = document.querySelector("main")!;
  main.setAttribute("role", retry ? "alert" : "status");
  document.querySelector("h1")!.textContent = title;
  document.querySelector("p")!.textContent = message;
  if (retry) {
    const button = document.createElement("button");
    button.textContent = "Thử tải lại PDF";
    button.onclick = retry;
    main.appendChild(button);
  }
}
