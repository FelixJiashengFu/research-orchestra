// Journal figure export. The preview is the exported SVG, not a lookalike.
import { locale, t } from "./i18n.js";
import { drawScene, pairedFigure, sceneSvg, withDpi } from "./figure.js";

const dpi = 600;

export function bindFigureExport({ $, download, toast }) {
  const dialog = $("figure-dialog"), width = $("figure-width"), tone = $("figure-tone");
  let data, simulated, scene;

  function render() {
    scene = pairedFigure(data, {
      width: Number(width.value),
      gray: tone.value === "gray",
      en: locale() === "en",
      simulated,
    });
    const file = new DOMParser().parseFromString(sceneSvg(scene), "image/svg+xml");
    $("figure-preview").replaceChildren(document.importNode(file.documentElement, true));
    $("figure-caption").textContent = scene.caption;
    $("figure-size").textContent = t(
      "成图 " + scene.width + " × " + scene.height + " mm，最小字号 7 pt。",
      "Prints at " + scene.width + " × " + scene.height + " mm with text no smaller than 7 pt.",
    );
  }
  width.onchange = tone.onchange = render;
  const name = (extension) => "paired-figure-" + width.value + "mm." + extension;

  $("figure-svg").onclick = () =>
    download(name("svg"), new Blob([sceneSvg(scene)], { type: "image/svg+xml" }));
  $("figure-png").onclick = async () => {
    const control = $("figure-png");
    control.disabled = true;
    try {
      const scale = dpi / 25.4, canvas = document.createElement("canvas");
      canvas.width = Math.round(scene.width * scale);
      canvas.height = Math.round(scene.height * scale);
      drawScene(canvas.getContext("2d", { alpha: false }), scene, scale);
      const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
      if (!blob) throw new Error("PNG");
      const bytes = withDpi(new Uint8Array(await blob.arrayBuffer()), dpi);
      download(name("png"), new Blob([bytes], { type: "image/png" }));
    } catch {
      toast(t("无法生成 PNG，请改用 SVG。", "The PNG could not be created. Use the SVG instead."));
    } finally {
      control.disabled = false;
    }
  };
  $("figure-copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(scene.caption);
      toast(t("图注已复制。", "Caption copied."));
    } catch {
      getSelection().selectAllChildren($("figure-caption"));
    }
  };
  $("export-figure").onclick = () => {
    render();
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  return {
    update(result, sample) {
      data = result;
      simulated = sample;
      if (!result && dialog.open) dialog.close();
      else if (dialog.open) render();
    },
  };
}
