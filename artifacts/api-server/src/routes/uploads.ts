import { Router, type IRouter, type Response } from "express";
import { UploadInvoicePhotoBody } from "@workspace/api-zod";
import { requireAuth, type AuthedRequest } from "../lib/auth";
import { getObjectFile, saveObject } from "../lib/storage";
import { signObject, verifyObjectSig } from "../lib/sign";

const router: IRouter = Router();

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/heic": ".heic",
};

router.post(
  "/uploads/invoice",
  requireAuth,
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = UploadInvoicePhotoBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "بيانات غير صالحة" });
      return;
    }
    const ext = EXT_BY_MIME[parsed.data.mimeType];
    if (!ext) {
      res.status(400).json({ message: "نوع الصورة غير مدعوم" });
      return;
    }
    const buffer = Buffer.from(parsed.data.imageBase64, "base64");
    if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
      res.status(400).json({ message: "حجم الصورة غير صالح" });
      return;
    }
    const key = await saveObject("invoices", buffer, parsed.data.mimeType, ext);
    const base = `${req.protocol}://${req.get("host")}`;
    const name = key.slice("invoices/".length);
    res.status(201).json({ url: `${base}/api/objects/${key}?sig=${signObject(name)}` });
  },
);

router.get("/objects/invoices/:name", async (req, res): Promise<void> => {
  const name = String(req.params["name"]);
  if (name.includes("/") || name.includes("..")) {
    res.status(400).json({ message: "غير صالح" });
    return;
  }
  const sig = typeof req.query["sig"] === "string" ? req.query["sig"] : "";
  if (!verifyObjectSig(name, sig)) {
    res.status(403).json({ message: "رابط غير مصرح" });
    return;
  }
  const file = getObjectFile(`invoices/${name}`);
  const [exists] = await file.exists();
  if (!exists) {
    res.status(404).json({ message: "الملف غير موجود" });
    return;
  }
  const [metadata] = await file.getMetadata();
  res.set({
    "Content-Type": metadata.contentType || "application/octet-stream",
    "Cache-Control": "private, max-age=3600",
  });
  file.createReadStream().on("error", () => {
    if (!res.headersSent) res.status(500).end();
  }).pipe(res);
});

export default router;
