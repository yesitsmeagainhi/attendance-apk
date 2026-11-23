import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";

type Status = { status: "pending" | "running" | "paused" | "successful" | "failed" | "missing"; reason: number };

type Native = {
  enqueue(url: string, fileName: string, title: string, mimeType: string, headers: Record<string, string>): Promise<number>;
  status(id: number): Promise<Status>;
  open(id: number): Promise<boolean>;
  remove(id: number): Promise<number>;
};

/** Android's system DownloadManager; null on iOS or an app build without the module. */
export const DownloadManager: Native | null =
  Platform.OS === "android" ? requireOptionalNativeModule<Native>("DownloadManager") : null;

/**
 * Download a file into the phone's Downloads folder and wait until it's done.
 * Resolves with the download id; rejects with an Error whose `httpStatus` is set
 * when the server refused the request.
 */
export async function downloadToDownloads(opts: {
  url: string; fileName: string; title: string; mimeType: string; headers: Record<string, string>; timeoutMs?: number;
}): Promise<number> {
  if (!DownloadManager) throw new Error("Direct download isn't available in this app build.");
  const id = await DownloadManager.enqueue(opts.url, opts.fileName, opts.title, opts.mimeType, opts.headers);
  const deadline = Date.now() + (opts.timeoutMs ?? 60_000);
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 400));
    const s = await DownloadManager.status(id);
    if (s.status === "successful") return id;
    if (s.status === "failed" || s.status === "missing") {
      DownloadManager.remove(id).catch(() => {});
      const err = new Error("Download failed") as Error & { httpStatus?: number };
      if (s.reason >= 400 && s.reason < 600) err.httpStatus = s.reason;
      throw err;
    }
  }
  // Still running (slow network): it carries on in the background and notifies when done
  return id;
}
