// STLの解析は大きいと数秒かかるので、画面を固めないようにWorkerで行う。
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  try {
    const positions = new STLLoader().parse(event.data).getAttribute("position").array as Float32Array;
    self.postMessage({ positions }, { transfer: [positions.buffer] });
  } catch {
    self.postMessage({ positions: null });
  }
};
