// three.js の場面。造形の座標は Z が上。描き直すのは操作と大きさの変化があったときだけ。
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { unzipSync, zipSync } from "three/examples/jsm/libs/fflate.module.js";
import { ThreeMFLoader } from "three/examples/jsm/loaders/3MFLoader.js";

const PLATE = 0x252b33;
const FILAMENT = 0xf2a516;
/** A1 mini のプレートの一辺（mm）。3MFの座標は左手前が原点 */
const PLATE_SIZE = 180;

/** 読めたが画面に出せないときの理由。文言をそのまま利用者に見せる。 */
export class ModelError extends Error {}

function parseStl(data: ArrayBuffer, signal: AbortSignal): Promise<THREE.Object3D> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./stl-worker.ts", import.meta.url), { type: "module" });
    const finish = (action: () => void) => {
      worker.terminate();
      action();
    };
    signal.addEventListener("abort", () => finish(() => reject(signal.reason)), { once: true });
    worker.onerror = () => finish(() => reject(new ModelError("ファイルを読み取れません")));
    worker.onmessage = (event: MessageEvent<{ positions: Float32Array | null }>) =>
      finish(() => {
        const { positions } = event.data;
        if (!positions?.length) return reject(new ModelError("ファイルを読み取れません"));
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
        resolve(new THREE.Mesh(geometry));
      });
    worker.postMessage(data, [data]);
  });
}

/** スライス結果の3MFはツールパスが大半を占める。表示に使わないので、展開せずに落とす */
function withoutGcode(data: ArrayBuffer): ArrayBuffer {
  let hasGcode = false;
  const entries = unzipSync(new Uint8Array(data), {
    filter: (file) => {
      if (!file.name.endsWith(".gcode")) return true;
      hasGcode = true;
      return false;
    },
  });
  return hasGcode ? (zipSync(entries, { level: 0 }).buffer as ArrayBuffer) : data;
}

export async function parseModel(type: string, data: ArrayBuffer, signal: AbortSignal): Promise<THREE.Object3D> {
  if (type === "stl") return parseStl(data, signal);
  // 3MFの解析はDOMParserを使うためWorkerへ出せない。「解析しています」を描いてから始める
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  signal.throwIfAborted();
  try {
    return new ThreeMFLoader().parse(withoutGcode(data));
  } catch {
    throw new ModelError("ファイルを読み取れません");
  }
}

function label(text: string, height: number): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const context = canvas.getContext("2d")!;
  context.font = "34px ui-monospace, Menlo, monospace";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#e2e8f0";
  context.fillText(text, 128, 32);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false }),
  );
  sprite.scale.set(height * 4, height, 1);
  return sprite;
}

export type Scene = ReturnType<typeof createScene>;

/** 画面に出さずに、一覧用の画像だけを作る。 */
export async function drawThumbnail(model: THREE.Object3D): Promise<Blob | null> {
  // 画面に置かない要素は大きさが0なので、captureの正方形でだけ描かれる
  const scene = createScene(document.createElement("div"));
  try {
    scene.show(model);
    return await scene.capture();
  } finally {
    scene.dispose();
  }
}

export function createScene(container: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.style.display = "block";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PLATE);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 10000);
  camera.up.set(0, 0, 1);
  const light = new THREE.DirectionalLight(0xffffff, 1.6);
  light.position.set(1, -1.5, 2);
  camera.add(light);
  scene.add(camera, new THREE.HemisphereLight(0xffffff, 0x3a424d, 1.4));

  const controls = new OrbitControls(camera, renderer.domElement);
  const render = () => renderer.render(scene, camera);
  controls.addEventListener("change", render);

  const resize = () => {
    const { clientWidth, clientHeight } = container;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    render();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  const guides = new THREE.Group();
  const dimensions = new THREE.Group();
  scene.add(guides, dimensions);
  let radius = 1;
  const center = new THREE.Vector3();

  /** 全体が画面に収まる位置へ戻す。 */
  const fit = () => {
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    const narrow = Math.min(half, Math.atan(Math.tan(half) * camera.aspect));
    const distance = (radius / Math.sin(narrow)) * 1.15;
    camera.position.set(1, -1.3, 0.9).setLength(distance).add(center);
    camera.near = distance / 100;
    camera.far = distance * 20;
    camera.updateProjectionMatrix();
    controls.target.copy(center);
    controls.update();
    render();
  };

  /**
   * 中心を原点へ置き、床の方眼（10mm）と寸法線を足す。戻り値は幅・奥行き・高さ（mm）。
   * `plate` を指定すると、方眼の代わりにプレートと「手前」を描き、プレート全体が入る位置から見る。
   */
  const show = (model: THREE.Object3D, { plate = false } = {}) => {
    const material = new THREE.MeshStandardMaterial({
      color: FILAMENT,
      roughness: 0.7,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    let meshes = 0;
    model.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.material = material;
        meshes += 1;
      }
    });
    const box = new THREE.Box3().setFromObject(model);
    if (meshes === 0 || box.isEmpty()) {
      throw new ModelError("3Dモデルが入っていないファイルです（スライス結果だけの3MFなど）");
    }
    const size = box.getSize(new THREE.Vector3());
    const middle = box.getCenter(new THREE.Vector3());
    model.position.sub(middle);
    scene.add(model);
    const modelRadius = Math.max(size.length() / 2, 1);
    // プレートの中心（モデルの中心を原点にした座標）
    const plateCenter = new THREE.Vector3(PLATE_SIZE / 2 - middle.x, PLATE_SIZE / 2 - middle.y, -size.z / 2);
    radius = plate ? Math.max(modelRadius, PLATE_SIZE * 0.5) : modelRadius;
    // 高い造形では床が下がるので、見る点も少し下げてプレートの手前が切れないようにする
    center.set(plate ? plateCenter.x : 0, plate ? plateCenter.y : 0, plate ? -size.z / 4 : 0);

    const [x, y, z] = [size.x / 2, size.y / 2, size.z / 2];
    const cells = plate ? PLATE_SIZE / 10 : Math.min(Math.ceil((Math.max(size.x, size.y) * 1.8) / 10), 100);
    const grid = new THREE.GridHelper(cells * 10, cells, 0x4a5462, 0x3a424d);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -z - 0.01;
    guides.add(grid);
    if (plate) {
      grid.position.set(plateCenter.x, plateCenter.y, -z - 0.01);
      const half = PLATE_SIZE / 2;
      const corners = [[-half, -half], [half, -half], [half, half], [-half, half]].map(
        ([a, b]) => new THREE.Vector3(plateCenter.x + a, plateCenter.y + b, -z),
      );
      const edge = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(corners),
        new THREE.LineBasicMaterial({ color: 0x8b98aa }),
      );
      const front = label("手前", radius * 0.17);
      front.position.set(plateCenter.x, plateCenter.y - half - radius * 0.08, -z);
      guides.add(edge, front);
    }

    const gap = modelRadius * 0.12;
    const v = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c);
    const points = [
      v(-x, -y - gap, -z), v(x, -y - gap, -z),
      v(x + gap, -y, -z), v(x + gap, y, -z),
      v(x + gap, y + gap, -z), v(x + gap, y + gap, z),
    ];
    dimensions.add(
      new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: 0xe2e8f0 }),
      ),
    );
    const height = radius * 0.12;
    [size.x, size.y, size.z].forEach((value, i) => {
      const sprite = label(value.toFixed(1), height);
      sprite.position.lerpVectors(points[i * 2], points[i * 2 + 1], 0.5);
      sprite.position.z += height * 0.6;
      dimensions.add(sprite);
    });
    fit();
    return { x: size.x, y: size.y, z: size.z };
  };

  return {
    show,
    fit,
    setDimensions(visible: boolean) {
      dimensions.visible = visible;
      render();
    },
    /** 一覧用の正方形の画像。方眼と寸法線は写さない。 */
    capture(): Promise<Blob | null> {
      const visible = [guides.visible, dimensions.visible];
      const position = camera.position.clone();
      guides.visible = dimensions.visible = false;
      renderer.setPixelRatio(1);
      renderer.setSize(384, 384, false);
      camera.aspect = 1;
      fit();
      const blob = new Promise<Blob | null>((resolve) => renderer.domElement.toBlob(resolve, "image/png"));
      [guides.visible, dimensions.visible] = visible;
      camera.position.copy(position);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      resize();
      controls.update();
      return blob;
    },
    dispose() {
      observer.disconnect();
      controls.dispose();
      scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        mesh.geometry?.dispose();
        for (const material of [mesh.material].flat()) {
          if (!material) continue;
          (material as THREE.SpriteMaterial).map?.dispose();
          material.dispose();
        }
      });
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
