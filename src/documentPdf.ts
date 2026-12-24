import { PDFDocument, PageSizes, type PDFFont } from "pdf-lib";
const korean = "/fonts/noto-sans-kr.ttf";
const japanese = "/fonts/noto-sans-jp.ttf";
// Only read document.xml. No HTML insertion, relationship fetching, macros or file writes.
async function wordText(source: Blob) {
  const { ZipReader, BlobReader, TextWriter } = await import(
    "@zip.js/zip.js/index-native.js"
  );
  const zip = new ZipReader(new BlobReader(source), { useWebWorkers: false });
  try {
    const main = (await zip.getEntries()).find(
      (entry) => entry.filename === "word/document.xml",
    );
    if (
      !main ||
      main.directory ||
      main.encrypted ||
      main.uncompressedSize > 4000000
    )
      throw Error("잠금이 없고 본문이 4MB 이하인 DOCX를 사용하세요.");
    const xml = await main.getData(new TextWriter(), {
      checkSignature: true,
      onprogress(n) {
        if (n > 4000000) throw Error("본문이 너무 큽니다.");
      },
    });
    if (/<!DOCTYPE/i.test(xml))
      throw Error("이 문서 형식은 지원하지 않습니다.");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror"))
      throw Error("DOCX 본문을 읽을 수 없습니다.");
    const ns = doc.documentElement.namespaceURI;
    if (!ns) throw Error("DOCX 형식이 아닙니다.");
    for (const tag of [
      "del",
      "moveFrom",
      "instrText",
      "drawing",
      "pict",
      "object",
      "txbxContent",
    ]) {
      for (const node of Array.from(doc.getElementsByTagNameNS(ns, tag)))
        node.remove();
    }
    if (
      ["vanish", "webHidden", "fldChar", "fldSimple"].some(
        (tag) => doc.getElementsByTagNameNS(ns, tag).length,
      )
    )
      throw Error(
        "숨김 텍스트나 자동 필드가 포함된 문서는 원본 앱에서 PDF로 저장해 주세요.",
      );
    return Array.from(doc.getElementsByTagNameNS(ns, "p"), (p) =>
      Array.from(p.getElementsByTagNameNS(ns, "*"), (x) =>
        x.localName === "t"
          ? x.textContent
          : x.localName === "tab"
            ? "    "
            : x.localName === "br"
              ? "\n"
              : "",
      ).join(""),
    ).join("\n");
  } finally {
    await zip.close();
  }
}
async function writeText(pdf: PDFDocument, source: string) {
  const text = source
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replaceAll("\t", "    ");
  if (!text.trim() || text.length > 60000)
    throw Error("텍스트가 비어 있거나 6만 자를 초과합니다.");
  const { default: fontkit } = await import("@pdf-lib/fontkit");
  pdf.registerFontkit(fontkit);
  async function load(url: string) {
    const res = await fetch(url);
    if (!res.ok) throw Error("글꼴을 불러올 수 없습니다.");
    const font = await pdf.embedFont(await res.arrayBuffer(), { subset: true });
    return { font, set: new Set(font.getCharacterSet()) };
  }
  const fonts = [await load(korean)];
  if ([...text].some((c) => c !== "\n" && !fonts[0].set.has(c.codePointAt(0)!)))
    fonts.push(await load(japanese));
  const [width, height] = PageSizes.A4,
    margin = 46,
    size = 11,
    leading = 18;
  let page = pdf.addPage(PageSizes.A4),
    x = margin,
    y = height - margin - size;
  function newline() {
    x = margin;
    y -= leading;
    if (y < margin) {
      if (pdf.getPageCount() >= 40)
        throw Error("40쪽을 초과하는 문서는 원본 앱에서 변환하세요.");
      page = pdf.addPage(PageSizes.A4);
      y = height - margin - size;
    }
  }
  const cache = new Map<string, { font: PDFFont; advance: number }>();
  let buffer = "",
    face: PDFFont | undefined,
    start = margin;
  function flush() {
    if (buffer && face)
      page.drawText(buffer, { x: start, y, font: face, size });
    buffer = "";
  }
  for (const char of text.trimEnd()) {
    if (char === "\n") {
      flush();
      newline();
      continue;
    }
    let glyph = cache.get(char);
    if (!glyph) {
      const font = fonts.find((f) => f.set.has(char.codePointAt(0)!))?.font;
      if (!font)
        throw Error(
          "지원하지 않는 문자가 있습니다. 원본 앱에서 PDF로 저장해 주세요.",
        );
      glyph = { font, advance: font.widthOfTextAtSize(char, size) };
      cache.set(char, glyph);
    }
    if (x + glyph.advance > width - margin) {
      flush();
      newline();
    }
    if (face !== glyph.font) flush();
    if (!buffer) {
      start = x;
      face = glyph.font;
    }
    buffer += char;
    x += glyph.advance;
  }
  flush();
}
export async function convert(source: Blob, ext: string) {
  const pdf = await PDFDocument.create();
  if (["jpg", "jpeg", "png"].includes(ext)) {
    const img = await createImageBitmap(source);
    try {
      if (img.width * img.height > 25000000)
        throw Error("이미지는 2,500만 화소 이하로 등록하세요.");
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 3000 / Math.max(img.width, img.height));
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const image = await pdf.embedJpg(canvas.toDataURL("image/jpeg", 0.96));
      const [w, h] = PageSizes.A4;
      const page = pdf.addPage(img.width > img.height ? [h, w] : [w, h]);
      const { width, height } = image.scaleToFit(
        page.getWidth(),
        page.getHeight(),
      );
      page.drawImage(image, {
        x: (page.getWidth() - width) / 2,
        y: (page.getHeight() - height) / 2,
        width,
        height,
      });
    } finally {
      img.close();
    }
  } else {
    if (ext !== "docx" && source.size > 250000)
      throw Error("텍스트 파일이 너무 큽니다.");
    await writeText(
      pdf,
      ext === "docx"
        ? await wordText(source)
        : new TextDecoder("utf-8", { fatal: true }).decode(
            await source.arrayBuffer(),
          ),
    );
  }
  return new Blob([new Uint8Array(await pdf.save())], {
    type: "application/pdf",
  });
}
