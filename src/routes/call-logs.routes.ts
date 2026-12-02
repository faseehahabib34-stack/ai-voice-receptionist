
import { Router } from "express";
import { handleCallLog } from "../controllers/call-logs.controller";

const router = Router();

router.post("/", handleCallLog);

export default router;
