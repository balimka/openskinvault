import { findTrades, type MarketSheet, type SearchData } from './finder';
import { scanAcross, scanPortfolio } from './optimizeTrades';

self.onmessage = ({
  data,
}: MessageEvent<SearchData & { portfolioMinimum?: number; sheets?: MarketSheet[] }>) => {
  const update = (progress: number) => self.postMessage({ progress });
  const result =
    data.portfolioMinimum == null
      ? findTrades(data, data.deep ? update : undefined)
      : data.sheets
      ? scanAcross(data, data.sheets, data.portfolioMinimum, update)
      : scanPortfolio(data, data.portfolioMinimum, update);
  self.postMessage(result);
};
