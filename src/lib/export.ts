import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { apiBytes } from "./api";

export type ExportFormat = "zip" | "json";

const MIME: Record<ExportFormat, string> = { zip: "application/zip", json: "application/json" };
const UTI: Record<ExportFormat, string> = { zip: "public.zip-archive", json: "public.json" };

/**
 * Downloads everything the user has put in — the same export as the web
 * app's — and hands it to the phone's share sheet, to save to Files or Drive,
 * send by mail, or open in a spreadsheet app. The copy kept in the cache is
 * overwritten by the next export.
 */
export async function exportData(format: ExportFormat): Promise<void> {
  const bytes = await apiBytes(`/api/users/me/export?format=${format}`);
  const file = new File(Paths.cache, `fromNowToSuccess-export.${format}`);
  if (file.exists) file.delete();
  file.create();
  file.write(bytes);
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing files is not available on this device.");
  await Sharing.shareAsync(file.uri, {
    mimeType: MIME[format],
    UTI: UTI[format],
    dialogTitle: "Save or send your data",
  });
}
