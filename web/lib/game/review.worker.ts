import { auditStory } from "./review";

self.onmessage = ({ data }: MessageEvent<string>) => {
  try {
    self.postMessage(auditStory(data));
  } catch {
    self.postMessage(null);
  }
};
