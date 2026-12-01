
import { Router } from "express";
import { getOpeningHours } from "../controllers/hours.controller";

const router = Router();

router.get("/", getOpeningHours);

export default router;
