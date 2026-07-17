import { Router, type IRouter } from "express";
import healthRouter from "./health";
import analyzeContractRouter from "./analyze-contract";
import assessSuppliersRouter from "./assess-suppliers";
import marketBriefingRouter from "./market-briefing";
import pulseInsightsRouter from "./pulse-insights";

const router: IRouter = Router();

router.use(healthRouter);
router.use(analyzeContractRouter);
router.use(assessSuppliersRouter);
router.use(marketBriefingRouter);
router.use(pulseInsightsRouter);

export default router;
