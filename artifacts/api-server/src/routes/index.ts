import { Router, type IRouter } from "express";
import healthRouter from "./health";
import analyzeContractRouter from "./analyze-contract";
import assessSuppliersRouter from "./assess-suppliers";

const router: IRouter = Router();

router.use(healthRouter);
router.use(analyzeContractRouter);
router.use(assessSuppliersRouter);

export default router;
