import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import usersRouter from "./users";
import projectsRouter from "./projects";
import craftsmenRouter from "./craftsmen";
import suppliersRouter from "./suppliers";
import entriesRouter from "./entries";
import financeRouter from "./finance";
import logsRouter from "./logs";
import reportsRouter from "./reports";
import uploadsRouter from "./uploads";
import whatsappRouter from "./whatsapp";
import inquiriesRouter from "./inquiries";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(usersRouter);
router.use(projectsRouter);
router.use(craftsmenRouter);
router.use(suppliersRouter);
router.use(entriesRouter);
router.use(financeRouter);
router.use(logsRouter);
router.use(reportsRouter);
router.use(uploadsRouter);
router.use(whatsappRouter);
router.use(inquiriesRouter);

export default router;
