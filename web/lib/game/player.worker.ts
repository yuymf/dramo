import { Playthrough, type Request, type Preview } from "./engine";

let run: Playthrough;
self.onmessage = ({ data }: MessageEvent<Request>) => {
  let result: Preview;
  try {
    if ("source" in data) {
      run = new Playthrough(data.source);
      result = { frame: run.play(data), json: run.json, warnings: run.warnings, jumps: run.jumps };
    } else {
      result = { frame: run.play(data) };
    }
  } catch (error) {
    result = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(result);
};
