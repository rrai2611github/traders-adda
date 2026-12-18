/** Names you can actually trade: the gate every screen runs behind. */
export const LIQUIDITY_FLOOR = { mcapCr: 300, turnoverCr: 5 };

/**
 * The wider floor the Core Setups screens and the breakout record use (BananaPatterns lists anything above ₹1 Cr a day
 * and ₹300 Cr). Everything that trades off the scan (breadth, Today's Picks, the Weekly Top 5, Buy ready, scanners) keeps
 * `LIQUIDITY_FLOOR`, so loosening the screens never moves a trading signal.
 */
export const SCREEN_FLOOR = { mcapCr: 300, turnoverCr: 1 };
