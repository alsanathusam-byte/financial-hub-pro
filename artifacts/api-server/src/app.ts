import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();
app.set("trust proxy", true);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

// Any unexpected failure returns an Arabic JSON message instead of Express's HTML error page.
app.use((err: unknown, req: Request, res: Response, _next: NextFunction): void => {
  const status = typeof err === "object" && err !== null && "status" in err && typeof err.status === "number"
    && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status >= 500) req.log?.error({ err }, "Unhandled request error");
  if (res.headersSent) return;
  res.status(status).json({
    message: status === 413
      ? "حجم البيانات المرسلة كبير جدًا."
      : status < 500 ? "الطلب غير صالح." : "حدث خطأ غير متوقع في الخادم. لم تُحفظ العملية، حاول مرة أخرى.",
  });
});

export default app;
