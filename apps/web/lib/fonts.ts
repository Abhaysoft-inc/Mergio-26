import { Finger_Paint } from "next/font/google";

// Finger Paint for the small lead-in labels ("WINTER 2026", section and stat labels); rules in
// app/globals.css. Everything else stays Geist.
export const fingerPaint = Finger_Paint({ weight: "400", subsets: ["latin"], variable: "--font-finger", display: "swap" });
