import { findTrades, type SearchData } from './finder';

self.onmessage = ({ data }: MessageEvent<SearchData>) => self.postMessage(findTrades(data));
