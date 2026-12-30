import { Color, GridHelper, type Object3D, PerspectiveCamera, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { PART_CATALOG } from "../core/catalog";
import { parseCharacterId } from "../core/characterId";
import { element } from "../crowd/controls";
import { createLitScene } from "../scene/capture";
import type { ShownPose } from "./simulation";

export interface Subject {
  id: string;
  title: string;
  object: Object3D;
  show: (clip: string, cycle: number) => void;
}

async function copyText(text: string): Promise<void> {
  // The clipboard API is missing on plain-http hosts other than localhost, such as a Tailscale name.
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const field = document.createElement("textarea");
  field.value = text;
  field.style.position = "fixed";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("Copy was refused");
}

function makeupRows(id: string): HTMLTableRowElement[] {
  const { parts } = parseCharacterId(PART_CATALOG, id);
  return PART_CATALOG.categories.map((category) => {
    const part = parts[category.id];
    const row = document.createElement("tr");
    row.insertCell().textContent = category.id;
    row.insertCell().textContent = part?.variant ?? "none";
    const tint = row.insertCell();
    if (part) {
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = part.tint;
      tint.append(swatch, part.tint);
    }
    return row;
  });
}

/** Shows one character on its own, in whatever pose it has in the crowd. */
export function mountPreviewPane(onClose: () => void): {
  open: (subject: Subject) => void;
  close: () => void;
  render: (pose: ShownPose) => void;
} {
  const pane = element<HTMLElement>("preview");
  const view = element<HTMLDivElement>("preview-view");
  const title = element<HTMLElement>("preview-title");
  const makeup = element<HTMLTableElement>("preview-makeup");
  const code = element<HTMLElement>("preview-id");
  const poseLabel = element<HTMLElement>("preview-pose");
  const copy = element<HTMLButtonElement>("preview-copy");

  const scene = createLitScene();
  scene.background = new Color(0x3a3e46);
  scene.add(new GridHelper(2, 8, 0x777777, 0x555555));
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.domElement.style.display = "block";
  view.append(renderer.domElement);
  const camera = new PerspectiveCamera(30, 1, 0.05, 50);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.85, 0);
  camera.position.set(1.9, 1.7, 3.6);
  controls.saveState();

  let subject: Subject | undefined;

  const close = (): void => {
    if (!subject) return;
    scene.remove(subject.object);
    subject = undefined;
    pane.hidden = true;
    onClose();
  };

  const open = (next: Subject): void => {
    if (subject) scene.remove(subject.object);
    subject = next;
    scene.add(next.object);
    title.textContent = next.title;
    code.textContent = next.id;
    makeup.replaceChildren(...makeupRows(next.id));
    copy.textContent = "Copy ID";
    pane.hidden = false;
    const { clientWidth, clientHeight } = view;
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    controls.reset();
  };

  copy.addEventListener("click", () => {
    if (!subject) return;
    copyText(subject.id).then(
      () => (copy.textContent = "Copied"),
      () => (copy.textContent = "Couldn't copy: select the ID above"),
    );
  });
  element<HTMLButtonElement>("preview-close").addEventListener("click", close);
  window.addEventListener("keydown", ({ key }) => {
    if (key === "Escape") close();
  });

  return {
    open,
    close,
    render: ({ clip, cycle }) => {
      if (!subject) return;
      subject.show(clip, cycle);
      const text = `${clip} ${Math.floor((cycle >= 1 ? cycle % 1 || 1 : cycle) * 100)}%`;
      if (poseLabel.textContent !== text) poseLabel.textContent = text;
      controls.update();
      renderer.render(scene, camera);
    },
  };
}
