import { findTrades, type SearchData } from './finder';

self.onmessage = ({ data }: MessageEvent<SearchData>) => {
  const result = findTrades(data, data.deep ? (progress) => self.postMessage({ progress }) : undefined);
  self.postMessage(result);
};
