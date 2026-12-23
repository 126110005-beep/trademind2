/** One place on the terrain: a stock at a moment in time. */
export interface Spot {
  symbol: string;
  /** Index into TerrainFrame.points. */
  index: number;
}
