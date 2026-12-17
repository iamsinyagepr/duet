// Assets: the website's files (public/, served as they are: public/images/
// logo.png at /images/logo.png) and the project's icon (duet.json's icon),
// which the website's favicon and install icons and the app's launcher
// icons are made from (duet dev's assets.go).
//
// Files: browse by folder or search, drop or pick files to upload, and for
// the one picked: its preview, where it's used, copy its address, rename or
// move it (what names it follows), delete it, or make it the icon.
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  MdAdd,
  MdAudiotrack,
  MdChevronRight,
  MdClose,
  MdContentCopy,
  MdCreateNewFolder,
  MdDelete,
  MdDescription,
  MdDriveFileRenameOutline,
  MdFolder,
  MdFontDownload,
  MdInsertDriveFile,
  MdSearch,
  MdUpload,
} from "react-icons/md";
import { SiClaude } from "react-icons/si";
import { assetAction, getAssets, iconPreviewURL, uploadAsset, type AssetFile, type Assets } from "../host/channel";
import { portalRoot } from "../host/portal";
import { onClaudeStep } from "./duetClaude";

/** Claude, for the helper at the top: App's Claude (duetClaude), or not set up yet. */
export type AssetsClaude = {
  /** Set up and signed in: a request goes straight to it. */
  ready: boolean;
  /** Working on something already. */
  running: boolean;
  ask(prompt: string): void;
  /** The whole Claude panel (to set it up, or to see the conversation). */
  openPanel(): void;
};

type Tab = "files" | "icon";
type Kind = "all" | AssetFile["kind"];
const KINDS: { kind: Kind; label: string }[] = [
  { kind: "all", label: "All" },
  { kind: "image", label: "Images" },
  { kind: "font", label: "Fonts" },
  { kind: "document", label: "Documents" },
  { kind: "media", label: "Audio & video" },
];

const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
/** Where the website serves it (the page's own address: duet dev serves public/). */
const served = (file: AssetFile) => "/" + file.path + "?v=" + encodeURIComponent(file.modified);
/** Asked for by their names (browsers, crawlers), not named in the project. */
const BY_NAME = new Set(["favicon.ico", "robots.txt", "sitemap.xml", "manifest.json", "apple-touch-icon.png"]);
const iconable = (path: string) => /\.(png|jpe?g|svg|webp)$/i.test(path);
/** The icon is read as it is (appicon decodes PNG and JPEG); others are drawn into a PNG first. */
const decodable = (path: string) => /\.(png|jpe?g)$/i.test(path);

/**
 * A picture drawn into a PNG, in the browser: an SVG (what Claude makes) or a
 * WebP, for what needs a PNG (the app icon; the phone app, which draws no
 * SVG). `side` makes it square at that size, the picture contained in it;
 * without it, the picture's own size twice over (crisp on a phone).
 */
async function pngOf(file: AssetFile, side?: number): Promise<File> {
  const picture = new Image();
  picture.src = served(file);
  await picture.decode();
  const natural = { w: picture.naturalWidth || 512, h: picture.naturalHeight || 512 };
  const canvas = document.createElement("canvas");
  if (side) {
    canvas.width = canvas.height = side;
    const scale = Math.min(side / natural.w, side / natural.h);
    const w = natural.w * scale, h = natural.h * scale;
    canvas.getContext("2d")!.drawImage(picture, (side - w) / 2, (side - h) / 2, w, h);
  } else {
    const scale = Math.min(2, 2048 / Math.max(natural.w, natural.h));
    canvas.width = Math.round(natural.w * scale);
    canvas.height = Math.round(natural.h * scale);
    canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("the picture couldn't be drawn as a PNG");
  return new File([blob], nameOf(file.path).replace(/\.[^.]+$/, "") + ".png", { type: "image/png" });
}

function KindIcon({ kind }: { kind: AssetFile["kind"] }) {
  if (kind === "font") return <MdFontDownload aria-hidden="true" />;
  if (kind === "document") return <MdDescription aria-hidden="true" />;
  if (kind === "media") return <MdAudiotrack aria-hidden="true" />;
  return <MdInsertDriveFile aria-hidden="true" />;
}

export function AssetsModal({ onClose, initialTab = "files", claude }: { onClose(): void; initialTab?: Tab; claude?: AssetsClaude }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [assets, setAssets] = useState<Assets>();
  const [problem, setProblem] = useState<string>();
  const [folder, setFolder] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [picked, setPicked] = useState<string>();
  const [renaming, setRenaming] = useState<string>();
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);
  const [choosingIcon, setChoosingIcon] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const iconInput = useRef<HTMLInputElement>(null);

  const read = () =>
    getAssets()
      .then(setAssets)
      .catch((failure: unknown) => setProblem(failure instanceof Error ? failure.message : String(failure)));
  useEffect(() => {
    void read();
  }, []);

  const act = (work: Promise<Assets>) => {
    setProblem(undefined);
    return work.then(setAssets).catch((failure: unknown) => {
      setProblem(failure instanceof Error ? failure.message : String(failure));
      throw failure;
    });
  };
  const upload = async (files: FileList | File[], into = folder): Promise<string[]> => {
    setProblem(undefined);
    const list = [...files];
    setUploading((n) => n + list.length);
    const paths: string[] = [];
    for (const file of list) {
      try {
        paths.push((await uploadAsset(file, into)).path);
      } catch (failure) {
        setProblem(`${file.name}: ${failure instanceof Error ? failure.message : String(failure)}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    await read();
    if (paths.length === 1) setPicked(paths[0]);
    return paths;
  };

  const needle = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const files = assets?.files ?? [];
    return files.filter((file) => (kind === "all" || file.kind === kind) && (needle ? file.path.toLowerCase().includes(needle) : folderOf(file.path) === folder));
  }, [assets, kind, needle, folder]);
  const subfolders = needle ? [] : (assets?.folders ?? []).filter((each) => folderOf(each) === folder);
  const file = assets?.files.find((each) => each.path === picked);
  const crumbs = folder ? folder.split("/") : [];

  const keyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      if (renaming !== undefined) setRenaming(undefined);
      else if (choosingIcon) setChoosingIcon(false);
      else onClose();
    }
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length) void upload(event.dataTransfer.files);
  };

  /** A picture as the project's icon: as it is (a PNG, a JPEG), or drawn into a 1024 PNG beside it first. */
  const useAsIcon = async (target: AssetFile) => {
    setProblem(undefined);
    try {
      let path = target.path;
      if (!decodable(path)) {
        setUploading((n) => n + 1);
        try {
          path = (await uploadAsset(await pngOf(target, 1024), folderOf(path))).path;
        } finally {
          setUploading((n) => n - 1);
        }
      }
      await act(assetAction("icon", path));
      setChoosingIcon(false);
      setTab("icon");
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure));
    }
  };
  /** A PNG copy of an SVG or a WebP, beside it: the phone app draws neither. */
  const pngCopy = async (target: AssetFile) => {
    setProblem(undefined);
    setUploading((n) => n + 1);
    try {
      const made = await uploadAsset(await pngOf(target), folderOf(target.path));
      await read();
      setPicked(made.path);
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setUploading((n) => n - 1);
    }
  };

  /** What the helper tells Claude, with the request: this folder, and how pictures are made and used. */
  const brief = (forIcon: boolean) => {
    const files = assets?.files ?? [];
    const listed = files
      .slice(0, 80)
      .map((each) => `- ${each.path}${each.usedIn.length ? ` (used in ${each.usedIn.join(", ")})` : ""}`)
      .join("\n");
    return [
      "<duet-focus>",
      "The Assets manager is open: the project's public/ folder. The website serves it as it is (public/images/x.png at /images/x.png), and the phone app carries its PNG, JPEG, WebP and GIF pictures. A page or component draws one with Image(src: \"/images/x.png\").",
      files.length ? `public/ has ${files.length} files:\n${listed}${files.length > 80 ? "\n- …" : ""}` : "public/ is empty.",
      picked ? `Picked in the manager: public/${picked}. That's what "this picture" means.` : "",
      assets?.icon.path ? `The app icon (duet.json's "icon"): public/${assets.icon.path}.` : "The project has no app icon yet (duet.json's \"icon\").",
      "To make a picture, write it as an SVG file in public/, in a folder that says what it is (images/, icons/, banners/), with a name that says what it shows. You can't write a PNG by hand; the manager draws PNGs from SVGs (the app icon; the phone app, which draws no SVG, gets one with its Make a PNG copy).",
      forIcon
        ? "This is for the app icon: write public/icons/app-icon.svg (another name if that exists), a square viewBox 0 0 1024 1024 with a solid background, the design filling about 70% of it, in the theme's colours, still clear at 48 pixels: a mark or one or two letters, no small text. Don't change duet.json's icon: the manager makes the icon from your SVG when you're done."
        : "To use a picture, edit the pages or components that should show it (Image(src: \"/…\")). To make one the app icon, set duet.json's \"icon\" to a PNG or JPEG in public/.",
      "</duet-focus>",
    ]
      .filter(Boolean)
      .join("\n");
  };

  const remove = (target: AssetFile) => {
    const warning = target.usedIn.length ? `\n\nIt's used in ${target.usedIn.join(", ")}: those would show nothing there.` : "";
    if (!window.confirm(`Delete public/${target.path}?${warning}`)) return;
    void act(assetAction("delete", target.path)).then(() => setPicked(undefined));
  };

  return createPortal(
    <div
      className="duet-pages-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="duet-pages duet-pkg duet-assets" role="dialog" aria-modal="true" aria-label="Assets" tabIndex={-1} onKeyDown={keyDown} ref={(box) => box && !box.contains(box.ownerDocument.activeElement) && box.focus()}>
        <header className="duet-pages-head">
          <strong className="duet-data-title">Assets</strong>
          <div className="duet-pkg-tabs" role="tablist" aria-label="Assets">
            <button type="button" role="tab" aria-selected={tab === "files"} onClick={() => setTab("files")}>
              Website files
            </button>
            <button type="button" role="tab" aria-selected={tab === "icon"} onClick={() => setTab("icon")}>
              App icon
            </button>
          </div>
          <span className="duet-code-spacer" />
          <button type="button" className="duet-pages-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <MdClose aria-hidden="true" />
          </button>
        </header>
        {problem && (
          <p className="duet-pkg-problem" role="alert">
            {problem}
          </p>
        )}
        {claude && (
          <AssetsHelper
            claude={claude}
            tab={tab}
            picked={picked}
            brief={brief}
            onDone={async (since, forIcon) => {
              // What Claude made, newest first: picked (or made the icon).
              const now = await getAssets().catch(() => undefined);
              if (!now) return;
              setAssets(now);
              const made = now.files.filter((each) => Date.parse(each.modified) >= since - 2000).sort((a, b) => Date.parse(b.modified) - Date.parse(a.modified));
              const first = made.find((each) => each.kind === "image") ?? made[0];
              if (!first) return;
              if (forIcon && iconable(first.path) && first.path !== now.icon.path) return void useAsIcon(first);
              setQuery("");
              setFolder(folderOf(first.path));
              setPicked(first.path);
            }}
          />
        )}
        {tab === "files" ? (
          <div
            className={"duet-assets-body" + (dragging ? " is-dragging" : "")}
            onDragOver={(event) => {
              if ([...event.dataTransfer.types].includes("Files")) {
                event.preventDefault();
                setDragging(true);
              }
            }}
            onDragLeave={(event) => {
              if (event.currentTarget === event.target) setDragging(false);
            }}
            onDrop={drop}
          >
            <div className="duet-assets-tools">
              <nav className="duet-assets-crumbs" aria-label="Folder">
                <button type="button" onClick={() => setFolder("")} aria-current={!folder}>
                  public
                </button>
                {crumbs.map((part, index) => (
                  <span key={index}>
                    <MdChevronRight aria-hidden="true" />
                    <button type="button" onClick={() => setFolder(crumbs.slice(0, index + 1).join("/"))} aria-current={index === crumbs.length - 1}>
                      {part}
                    </button>
                  </span>
                ))}
              </nav>
              <span className="duet-code-spacer" />
              <label className="duet-assets-search">
                <MdSearch aria-hidden="true" />
                <input value={query} placeholder="Search every folder" aria-label="Search files" onChange={(event) => setQuery(event.target.value)} />
              </label>
              <button
                type="button"
                className="duet-assets-button"
                onClick={() => {
                  const name = window.prompt("New folder's name", "images");
                  const clean = name?.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
                  if (clean) void act(assetAction("folder", folder ? `${folder}/${clean}` : clean)).then(() => setFolder(folder ? `${folder}/${clean}` : clean));
                }}
              >
                <MdCreateNewFolder aria-hidden="true" /> New folder
              </button>
              <button type="button" className="duet-assets-button is-primary" onClick={() => fileInput.current?.click()}>
                <MdUpload aria-hidden="true" /> Upload
              </button>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                onChange={(event) => {
                  if (event.target.files?.length) void upload(event.target.files);
                  event.target.value = "";
                }}
              />
            </div>
            <div className="duet-assets-kinds" role="radiogroup" aria-label="Show">
              {KINDS.map((each) => (
                <button key={each.kind} type="button" role="radio" aria-checked={kind === each.kind} onClick={() => setKind(each.kind)}>
                  {each.label}
                </button>
              ))}
              {uploading > 0 && <span className="duet-assets-note">Uploading {uploading}…</span>}
            </div>
            <div className="duet-assets-main">
              <div className="duet-assets-grid" aria-label="Files">
                {!assets && <p className="duet-assets-note">Reading public/…</p>}
                {assets && subfolders.length === 0 && shown.length === 0 && (
                  <p className="duet-assets-empty">
                    {needle ? "No file matches." : "Nothing here yet. Drop files here, or Upload: images, fonts, documents, audio and video."}
                  </p>
                )}
                {subfolders.map((each) => (
                  <button key={each} type="button" className="duet-asset-tile is-folder" onClick={() => setFolder(each)} title={each}>
                    <span className="duet-asset-thumb">
                      <MdFolder aria-hidden="true" />
                    </span>
                    <span className="duet-asset-name">{nameOf(each)}</span>
                    <small>{assets?.files.filter((f) => f.path.startsWith(each + "/")).length ?? 0} files</small>
                  </button>
                ))}
                {shown.map((each) => (
                  <button
                    key={each.path}
                    type="button"
                    className={"duet-asset-tile" + (each.path === picked ? " is-picked" : "")}
                    onClick={() => {
                      setPicked(each.path);
                      setRenaming(undefined);
                    }}
                    onDoubleClick={() => setRenaming(each.path)}
                    title={each.path}
                  >
                    <span className="duet-asset-thumb">{each.kind === "image" ? <img src={served(each)} alt="" loading="lazy" /> : <KindIcon kind={each.kind} />}</span>
                    <span className="duet-asset-name">{nameOf(each.path)}</span>
                    <small>
                      {size(each.size)}
                      {each.path === assets?.icon.path ? " · icon" : each.usedIn.length || BY_NAME.has(each.path) ? "" : " · unused"}
                    </small>
                  </button>
                ))}
              </div>
              <aside className="duet-assets-detail" aria-label="The file picked">
                {!file ? (
                  <p className="duet-assets-note">Pick a file to see it, where it's used, and what to do with it.</p>
                ) : (
                  <Detail
                    key={file.path}
                    file={file}
                    isIcon={file.path === assets?.icon.path}
                    renaming={renaming === file.path}
                    copied={copied}
                    onRename={() => setRenaming(file.path)}
                    onRenamed={(to) => {
                      setRenaming(undefined);
                      if (to && to !== file.path)
                        void act(assetAction("rename", file.path, to)).then(() => {
                          setPicked(to);
                          setFolder(folderOf(to));
                        });
                    }}
                    onCopy={() => {
                      void navigator.clipboard?.writeText("/" + file.path);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1200);
                    }}
                    onDelete={() => remove(file)}
                    onIcon={() => void useAsIcon(file)}
                    onPngCopy={/\.(svg|webp)$/i.test(file.path) ? () => void pngCopy(file) : undefined}
                  />
                )}
              </aside>
            </div>
            {dragging && <div className="duet-assets-drop">Drop to upload into public/{folder}</div>}
          </div>
        ) : (
          <IconTab
            assets={assets}
            choosing={choosingIcon}
            onChoose={setChoosingIcon}
            onPick={(path) => {
              const target = assets?.files.find((each) => each.path === path);
              if (target) void useAsIcon(target);
            }}
            onClear={() => void act(assetAction("icon", ""))}
            onUpload={() => iconInput.current?.click()}
          />
        )}
        <input
          ref={iconInput}
          type="file"
          accept="image/png,image/jpeg,image/svg+xml,image/webp"
          hidden
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            event.target.value = "";
            if (!chosen) return;
            void upload([chosen], "icons").then(async (paths) => {
              const target = paths[0] && (await getAssets()).files.find((each) => each.path === paths[0]);
              if (target) void useAsIcon(target);
            });
          }}
        />
      </div>
    </div>,
    portalRoot(),
  );
}

/** The file picked: a preview, its facts, where it's used, and what to do with it. */
function Detail({
  file,
  isIcon,
  renaming,
  copied,
  onRename,
  onRenamed,
  onCopy,
  onDelete,
  onIcon,
  onPngCopy,
}: {
  file: AssetFile;
  isIcon: boolean;
  renaming: boolean;
  copied: boolean;
  onRename(): void;
  onRenamed(to?: string): void;
  onCopy(): void;
  onDelete(): void;
  onIcon(): void;
  onPngCopy?(): void;
}) {
  const [dimensions, setDimensions] = useState<string>();
  const [to, setTo] = useState(file.path);
  return (
    <div className="duet-asset-detail">
      <div className="duet-asset-preview">
        {file.kind === "image" ? (
          <img src={served(file)} alt={nameOf(file.path)} onLoad={(event) => setDimensions(`${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight}`)} />
        ) : file.kind === "media" && /\.(mp4|webm)$/i.test(file.path) ? (
          <video src={served(file)} controls />
        ) : file.kind === "media" ? (
          <audio src={served(file)} controls />
        ) : (
          <KindIcon kind={file.kind} />
        )}
      </div>
      {renaming ? (
        <form
          className="duet-asset-rename"
          onSubmit={(event) => {
            event.preventDefault();
            onRenamed(to.trim().replace(/^\/+/, ""));
          }}
        >
          <label>
            <span>Path in public/ (a folder in it moves it)</span>
            <input autoFocus value={to} onChange={(event) => setTo(event.target.value)} onFocus={(event) => event.target.setSelectionRange(folderOf(file.path).length ? folderOf(file.path).length + 1 : 0, file.path.lastIndexOf("."))} />
          </label>
          <div>
            <button type="submit" className="duet-assets-button is-primary">
              Rename
            </button>
            <button type="button" className="duet-assets-button" onClick={() => onRenamed()}>
              Cancel
            </button>
          </div>
          {file.usedIn.length > 0 && <small>What names it ({file.usedIn.length}) follows the new path.</small>}
        </form>
      ) : (
        <strong className="duet-asset-title">{nameOf(file.path)}</strong>
      )}
      <dl className="duet-asset-facts">
        <dt>Address</dt>
        <dd>
          <code>/{file.path}</code>
          <button type="button" className="duet-asset-copy" onClick={onCopy} title="Copy the address, for an Image's src">
            <MdContentCopy aria-hidden="true" /> {copied ? "Copied" : "Copy"}
          </button>
        </dd>
        <dt>Size</dt>
        <dd>
          {size(file.size)}
          {dimensions ? ` · ${dimensions}` : ""}
        </dd>
        <dt>Changed</dt>
        <dd>{new Date(file.modified).toLocaleString()}</dd>
        <dt>Used in</dt>
        <dd>
          {file.usedIn.length ? (
            file.usedIn.map((source) => <code key={source}>{source}</code>)
          ) : (
            <span className="duet-assets-note">{BY_NAME.has(file.path) ? "Browsers ask for it by its name." : "Nothing names it."}</span>
          )}
        </dd>
      </dl>
      <div className="duet-asset-actions">
        {!renaming && (
          <button type="button" className="duet-assets-button" onClick={onRename}>
            <MdDriveFileRenameOutline aria-hidden="true" /> Rename or move
          </button>
        )}
        {iconable(file.path) && !isIcon && (
          <button type="button" className="duet-assets-button" onClick={onIcon} title="The website's favicon and install icons, and the app's launcher icons, are made from it">
            Use as the app icon
          </button>
        )}
        {onPngCopy && (
          <button type="button" className="duet-assets-button" onClick={onPngCopy} title="The phone app draws PNG, JPEG, WebP and GIF pictures, not SVG: a PNG beside it, at twice its size">
            Make a PNG copy
          </button>
        )}
        {isIcon && <span className="duet-assets-note">The project's icon.</span>}
        <button type="button" className="duet-assets-button is-danger" onClick={onDelete}>
          <MdDelete aria-hidden="true" /> Delete
        </button>
      </div>
    </div>
  );
}

/** The project's icon: it, what's made from it (each platform's look), and picking another. */
function IconTab({
  assets,
  choosing,
  onChoose,
  onPick,
  onClear,
  onUpload,
}: {
  assets?: Assets;
  choosing: boolean;
  onChoose(on: boolean): void;
  onPick(path: string): void;
  onClear(): void;
  onUpload(): void;
}) {
  const icon = assets?.icon;
  const current = assets?.files.find((file) => file.path === icon?.path);
  const version = current?.modified ?? "";
  const pictures = (assets?.files ?? []).filter((file) => iconable(file.path));
  const has = !!icon?.path && !icon.problem;

  return (
    <div className="duet-assets-body duet-icon-tab">
      <section className="duet-icon-source">
        <div className="duet-icon-big" style={{ background: icon?.background }}>
          {has ? <img src={iconPreviewURL(256, { version })} alt="The project's icon" /> : <MdAdd aria-hidden="true" />}
        </div>
        <div className="duet-icon-about">
          <strong>{has ? `public/${icon!.path}` : icon?.path ? `public/${icon.path}` : "No icon yet"}</strong>
          {icon?.problem && <p className="duet-pkg-problem">{icon.problem}</p>}
          {has && icon!.width && (
            <p className="duet-assets-note">
              {icon!.width} × {icon!.height}
            </p>
          )}
          {icon?.advice.map((note) => (
            <p key={note} className="duet-icon-advice">
              {note}
            </p>
          ))}
          <p className="duet-assets-note">
            One square picture (1024 × 1024 is best; an SVG or WebP is drawn into a PNG first), and Duet makes every icon from it: the website's favicon and install icons with
            each build, and the app's launcher icons for Android and iOS with each build of the app. A phone shows a new launcher icon when the app is next installed (Run on
            mobile), not on a hot reload. Maskable and iOS icons are drawn on the theme's background ({icon?.background}).
          </p>
          <div className="duet-asset-actions">
            <button type="button" className="duet-assets-button is-primary" onClick={onUpload}>
              <MdUpload aria-hidden="true" /> Upload a picture
            </button>
            <button type="button" className="duet-assets-button" onClick={() => onChoose(!choosing)} aria-expanded={choosing}>
              Choose from the website's files
            </button>
            {icon?.path && (
              <button type="button" className="duet-assets-button is-danger" onClick={onClear}>
                Remove the icon
              </button>
            )}
          </div>
        </div>
      </section>
      {choosing && (
        <section className="duet-icon-choose" aria-label="Pictures in public/">
          {pictures.length === 0 && <p className="duet-assets-note">No PNG, JPEG, SVG or WebP in public/ yet: upload one, or ask Claude to make one.</p>}
          {pictures.map((file) => (
            <button key={file.path} type="button" className={"duet-asset-tile" + (file.path === icon?.path ? " is-picked" : "")} onClick={() => onPick(file.path)} title={file.path}>
              <span className="duet-asset-thumb">
                <img src={served(file)} alt="" loading="lazy" />
              </span>
              <span className="duet-asset-name">{nameOf(file.path)}</span>
            </button>
          ))}
        </section>
      )}
      {has && (
        <section className="duet-icon-made" aria-label="What's made from it">
          <figure>
            <div className="duet-icon-tabmock">
              <img src={iconPreviewURL(64, { version })} alt="" width={16} height={16} />
              <span>{document.title || "The website"}</span>
            </div>
            <figcaption>
              Favicon <small>favicon.png, 64</small>
            </figcaption>
          </figure>
          <figure>
            <img className="duet-icon-shape is-plain" src={iconPreviewURL(192, { version })} alt="" />
            <figcaption>
              Website install <small>icons/Icon-192, -512</small>
            </figcaption>
          </figure>
          <figure>
            <img className="duet-icon-shape is-circle" src={iconPreviewURL(192, { version, padding: 0.1, background: true })} alt="" />
            <figcaption>
              Maskable <small>cut to the phone's shape</small>
            </figcaption>
          </figure>
          <figure>
            <img className="duet-icon-shape is-android" src={iconPreviewURL(192, { version })} alt="" />
            <figcaption>
              Android app <small>mipmap 48–192</small>
            </figcaption>
          </figure>
          <figure>
            <img className="duet-icon-shape is-ios" src={iconPreviewURL(180, { version, background: true })} alt="" />
            <figcaption>
              iOS app <small>AppIcon, on the background</small>
            </figcaption>
          </figure>
        </section>
      )}
    </div>
  );
}

/** Suggestions, by tab: what's usually wanted here. */
const SUGGESTIONS: Record<Tab, string[]> = {
  files: ["Make a logo from the business's name and colours", "Make a banner for the top of the home page", "Make a picture for products that have none", "Put the picked picture on the home page"],
  icon: ["Make an app icon from the business's name and colours", "Make an app icon from the logo", "A simpler icon: one letter on the brand colour"],
};

/**
 * Claude, for assets: a request (or a suggestion) goes to the project's
 * Claude with what's in public/ and how pictures are made and used here; its
 * steps show below as it works, and when it's done the manager picks what it
 * made (or, for the icon, makes it the icon).
 */
function AssetsHelper({
  claude,
  tab,
  picked,
  brief,
  onDone,
}: {
  claude: AssetsClaude;
  tab: Tab;
  picked?: string;
  brief(forIcon: boolean): string;
  onDone(since: number, forIcon: boolean): void | Promise<void>;
}) {
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<{ since: number; forIcon: boolean }>();
  const [step, setStep] = useState<string>();
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!asked) return;
    return onClaudeStep((each) => {
      if (each.kind === "say") setStep(each.text);
      else if (each.kind === "edit") setStep(`Writing ${each.path}…`);
      else if (each.kind === "read") setStep(`Reading ${each.path}…`);
      else if (each.kind === "end") {
        setStep(each.failed ? "Claude stopped before it was done: the conversation says why." : undefined);
        const was = asked;
        setAsked(undefined);
        // After the save has landed.
        setTimeout(() => void done.current(was.since, was.forIcon), 600);
      }
    });
  }, [asked]);

  const send = (request: string) => {
    const message = request.trim();
    if (!message) return;
    if (!claude.ready) return claude.openPanel();
    if (claude.running) return setStep("Claude is busy with something else: it's in the Claude panel.");
    const forIcon = tab === "icon";
    setAsked({ since: Date.now(), forIcon });
    setStep("Asking Claude…");
    setText("");
    claude.ask(`${brief(forIcon)}\n\n${message}`);
  };

  const working = !!asked;
  return (
    <section className="duet-assets-helper" aria-label="Claude, for assets">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          send(text);
        }}
      >
        <SiClaude aria-hidden="true" className="duet-assets-helper-mark" />
        <input
          value={text}
          disabled={working}
          onChange={(event) => setText(event.target.value)}
          placeholder={tab === "icon" ? "Ask Claude to make the app icon…" : picked ? "Ask Claude to make a picture, or to use this one somewhere…" : "Ask Claude to make a picture (a logo, a banner…) or to put one on a page…"}
          aria-label="Ask Claude"
        />
        <button type="submit" className="duet-assets-button is-primary" disabled={working || !text.trim()}>
          {claude.ready ? "Ask" : "Set up Claude"}
        </button>
      </form>
      {working || step ? (
        <p className="duet-assets-helper-step" role="status">
          {working && <span className="duet-assets-helper-dot" aria-hidden="true" />}
          {step}
          <button type="button" className="duet-assets-helper-link" onClick={claude.openPanel}>
            The conversation
          </button>
        </p>
      ) : (
        <div className="duet-assets-helper-chips">
          {SUGGESTIONS[tab]
            .filter((each) => picked || !each.includes("picked"))
            .map((each) => (
              <button key={each} type="button" onClick={() => send(each)}>
                {each}
              </button>
            ))}
        </div>
      )}
    </section>
  );
}
