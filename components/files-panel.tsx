import { ScreenFade } from "@/components/screen-fade";
import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { appAlert } from "@/lib/app-alert";
import { fileUriFor } from "@/lib/files-api";
import { hiddenLast, isDotName, topFolders, type TopItem } from "@/shared/folder-top";
import { isNoteFile, runNoteImport } from "@/lib/note-import";
import { ArchiveSheet } from "@/components/archive-sheet";
import { JobBar, UndoBar } from "@/components/job-bar";
import { findConflicts, runJob, type JobHandle } from "@/lib/file-jobs";
import { nativeJson } from "@/lib/phone-control";
import { conflictText, type JobKind, type JobStatus, type Policy } from "@/shared/file-jobs";
import { MaterialIcons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { Image as ExpoImage } from "expo-image";
import { scrollTick } from "@/lib/smooth";
import { calm } from "@/lib/calm";
import { makeJumpWatch } from "@/lib/jump-log";
import { fileCellHeight, fileRowHeight } from "@/shared/row-height";
import { TEXT_SCALE } from "@/shared/files-theme";
import { logActivity } from "@/lib/activity";
import { loadCategoryAll } from "@/lib/category-load";
import { catchUp, refreshNow } from "@/lib/index-fresh";
import { loadHidden, loadSongs } from "@/lib/music-library";
import { FoldersSheet } from "@/components/songs-panel";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, BackHandler, FlatList, Image, PixelRatio, ScrollView, StatusBar, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { Press as Pressable } from "@/components/press";
import { LOOK as LOOK_BASE } from "@/constants/look";
import { themedLook, themedStyles, useFilesLook } from "@/lib/files-theme";

const LOOK = themedLook(LOOK_BASE);

import {
  browse,
  browseAsync,
  loadRecents,
  saveRecents,
  thumbCached,
  thumbRequest,
  createText,
  folderSize,
  loadFavorites,
  loadGrid,
  loadViewModes,
  saveViewModes,
  readText,
  renameMany,
  saveFavorites,
  saveGrid,
  saveText,
  unzipItem,
  unpackSelected,
  sevenZipPaths,
  zipPaths,
  zipWithPassword,
  canUseFiles,
  hasAccess,
  listRecycle,
  deleteRecycled,
  emptyRecycle,
  loadOps,
  makeFolder,
  openAccessSettings,
  openItem,
  renameItem,
  restoreItem,
  search,
  storageLine,
  transfer,
  trashMany,
  type RecycleItem,
  undoOp,
  apkIconUri,
} from "@/lib/files-api";
import { canUndo, pushRecent, rememberSort, sortFor, type SortMemory, crumbs, describeItem, isEditable, isFavorite, isArchive, toggleFavorite, type Favorite, type RenameOptions, filterItems, ICONS, joinPath, kindOf, opSummary, parentOf, sortItems, toggleIn, validName, type FileItem, type FileOp, type Kind, type SortKey } from "@/shared/files";
import { formatBytes } from "@/shared/phone-format";
import { expandForSend } from "@/lib/link";
import type { SharedFile } from "@/shared/share";
import { apkInfo, canInstallApks, categoryFiles, categoryStats, duplicateGroups, junkScan, openInstallSettings, prepareIndex, storageVolumes, type LensSort, type Volume } from "@/lib/storage-api";
import { isRedundant, mergeApkInfo, type ApkRow } from "@/shared/apk";
import { cleanupCards, DOWNLOAD_DAYS, SCREENSHOT_DAYS, VIDEO_DAYS, type CleanupCard, type CleanupInput } from "@/shared/cleanup";
import { categoryLabel, LARGE_BYTES, reclaimable, sumBytes, type CategoryId, type DupGroup, type Stats } from "@/shared/storage-view";
import { ApksPage, CleanupPage, DuplicatesPage, HomePage, StoragePage } from "./storage-pages";
import { FileViewer, type ViewItem } from "./file-viewer";
import { MusicBar } from "./music-player";
import { openLists, openSongs, pickPlaylist, playQueue } from "@/lib/music";
import { DocViewer } from "./doc-viewer";
import { UniversalSearch } from "./universal-search";
import { docKind } from "@/shared/docs";
import { FileIcon } from "@/components/art-icons";
import { GalleryGrid } from "@/components/gallery-grid";
import { cleanPins, inAlbum, modeFor, PIN_KEY, togglePin as toggleFolderPin, type Album, type ModeMap, type ViewMode } from "@/shared/gallery-view";
import { rememberPosition, savedPosition, useResume } from "@/lib/position";
import { kv } from "@/lib/storage";
import { getAppearance, getTextSize, loadFilesLook, setAppearance, setTextSize } from "@/lib/files-theme";
import { appearanceLabel, nextAppearance, nextTextSize, textSizeLabel } from "@/shared/files-theme";
import { recycleFolder, recycleTitle, recycleWhen } from "@/shared/recycle";
import { BatchRename, MoreMenu, TextEditor } from "./files-overlays";
import { AppSizesPage, BackupPage, DetailsSheet, PasswordPrompt, VaultPage, WifiSharePanel } from "./files-extras";

type IconName = ComponentProps<typeof MaterialIcons>["name"];
type Page = "home" | "files" | "storage" | "dups" | "cleanup" | "apks" | "backup" | "vault" | "appsizes" | "recycle" | "history";
type Lens = { /** A whole category (Images, Videos ...) as opposed to a cleanup or search list: it can be shown by date or by folder. */ plain?: boolean; title: string; kind: string; sort: LensSort; minBytes: number; sinceDays: number; total: number; from: Page };
type Prompt = { title: string; initial: string; ok: string; run: (value: string) => void } | null;
type Clip = { kind: "copy" | "move"; paths: string[] } | null;

const SORTS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "date", label: "Date" },
  { key: "size", label: "Size" },
  { key: "type", label: "Type" },
];
const EMPTY_CLEAN: CleanupInput = { dupCount: 0, dupBytes: 0, oldVideos: { count: 0, bytes: 0 }, oldScreenshots: { count: 0, bytes: 0 }, oldDownloads: { count: 0, bytes: 0 }, apks: { count: 0, bytes: 0 }, junk: { count: 0, bytes: 0 }, emptyFolders: 0 };

export function FilesPanel({ onClose, pick, onSend }: { onClose: () => void; pick?: (item: FileItem) => void; /** Sends files to the user's other phone or PC (opens the send sheet). */ onSend?: (files: SharedFile[]) => void }) {
  useFilesLook();
  const { width } = useWindowDimensions();
  const [favs, setFavs] = useState<Favorite[]>([]);
  const [recents, setRecents] = useState<Favorite[]>([]);
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    void loadRecents().then(setRecents);
  }, []);
  const [grid, setGrid] = useState(false);
  const [viewModes, setViewModes] = useState<ModeMap>({});
  const [album, setAlbum] = useState<string | null>(null);
  const [lensDesc, setLensDesc] = useState(false);
  const [pins, setPins] = useState<string[]>([]);
  const lensLoad = useRef(0);
  useEffect(() => {
    void kv.getItem(PIN_KEY).then((v) => setPins(cleanPins(v ? JSON.parse(v) : []))).catch(() => undefined);
  }, []);
  const pinFolder = (path: string) => {
    const next = toggleFolderPin(pins, path);
    setPins(next);
    void kv.setItem(PIN_KEY, JSON.stringify(next)).catch(() => undefined);
  };
  useEffect(() => {
    void loadViewModes().then(setViewModes);
  }, []);
  const [searchOpen, setSearchOpen] = useState(false);
  const [usearch, setUsearch] = useState(false);
  const [more, setMore] = useState(false);
  const [editor, setEditor] = useState<{ path: string; name: string; text: string } | null>(null);
  const [batch, setBatch] = useState(false);
  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [docView, setDocView] = useState<{ path: string; name: string } | null>(null);
  const [viewer, setViewer] = useState<{ items: ViewItem[]; index: number } | null>(null);
  const [wifi, setWifi] = useState(false);
  const [vaultPending, setVaultPending] = useState<string[] | null>(null);
  const [archive, setArchive] = useState<{ path: string; name: string; password: string } | null>(null);
  const [pwAsk, setPwAsk] = useState<{ kind: "unpack" | "zip" | "look"; paths: string[]; error?: string } | null>(null);
  const [detailsPath, setDetailsPath] = useState<string | null>(null);
  const [apkRows, setApkRows] = useState<ApkRow[] | null>(null);
  const [apkSel, setApkSel] = useState<string[]>([]);
  const [cleanIn, setCleanIn] = useState<CleanupInput>(EMPTY_CLEAN);
  const [checking, setChecking] = useState(false);
  const cleanLists = useRef<Record<string, FileItem[]>>({});
  const [access, setAccess] = useState(hasAccess());
  const [page, setPage] = useState<Page>("home");
  const [rootDirs, setRootDirs] = useState<TopItem[]>([]);
  useEffect(() => {
    if (page !== "home" || !access) return;
    let live = true;
    void browseAsync("", true).then((r) => { if (live && r.ok) setRootDirs((r.items as TopItem[]).filter((i) => i.dir)); });
    return () => { live = false; };
  }, [page, access]);
  const [lens, setLens] = useState<Lens | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [largeBytes, setLargeBytes] = useState<number | null>(null);
  const [dupGroups, setDupGroups] = useState<DupGroup[] | null>(null);
  const [dupLoading, setDupLoading] = useState(false);
  const [dupSel, setDupSel] = useState<string[]>([]);
  const [path, setPath] = useState("");
  const [items, setItems] = useState<FileItem[]>([]);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FileItem[] | null>(null);
  const [sort, setSort] = useState<SortKey>("name");
  const [desc, setDesc] = useState(false);
  const [hidden, setHiddenState] = useState(false);
  useEffect(() => {
    void kv.getItem("diablo.files.hidden.v1").then((v) => v === "1" && setHiddenState(true)).catch(() => undefined);
  }, []);
  const setHidden = (v: boolean) => {
    setHiddenState(v);
    void kv.setItem("diablo.files.hidden.v1", v ? "1" : "0").catch(() => undefined);
  };
  const [selected, setSelected] = useState<string[]>([]);
  const foundPaths = useRef<Set<string>>(new Set());
  const foundQuery = useRef("");
  const [lensSearch, setLensSearch] = useState(false);
  const [lensQuery, setLensQuery] = useState("");
  const showHiddenAudio = useRef(false);
  const [hiddenAudio, setHiddenAudio] = useState(0);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [lensAll, setLensAll] = useState<FileItem[] | null>(null);
  const [clip, setClip] = useState<Clip>(null);
  const [note, setNote] = useState("");
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [promptText, setPromptText] = useState("");
  const [space, setSpace] = useState<{ free: number; total: number } | null>(null);
  const [recycle, setRecycle] = useState<RecycleItem[]>([]);
  const [ops, setOps] = useState<FileOp[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void loadFilesLook();
  }, []);
  const [job, setJob] = useState<{ status: JobStatus | null; handle: JobHandle; cancelling: boolean } | null>(null);
  const [undo, setUndo] = useState<{ text: string; opId: string } | null>(null);
  /** Free space and the home-page counts, read again right after any change so they are never out of date. */
  const refreshNumbers = () => {
    setSpace(storageLine());
    setStats(categoryStats());
  };
  // Action messages ("Moved 50 to the recycle folder.") fade away on their own; a tap still closes them at once.
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), note.length > 70 ? 8000 : 4000);
    return () => clearTimeout(t);
  }, [note]);
  const listRef = useRef<FlatList<FileItem>>(null);
  const jumpWatch = useRef(makeJumpWatch("Files"));
  // The text size rows must make room for: the phone's own text size times Diablo's Files text size.
  const rowK = PixelRatio.getFontScale() * TEXT_SCALE[getTextSize()];
  const resume = useResume(lens ? `lens:${lens.title}` : path ? `dir:${path}` : null, (y) => listRef.current?.scrollToOffset({ offset: y, animated: false }));

  // Sort and order are remembered for each folder.
  const sortMem = useRef<SortMemory>({});
  useEffect(() => {
    void kv.getItem("diablo.files.sort.v1").then((v) => {
      if (v) sortMem.current = JSON.parse(v) as SortMemory;
    }).catch(() => undefined);
  }, []);
  const chooseSort = (key: SortKey, d: boolean) => {
    setSort(key);
    setDesc(d);
    sortMem.current = rememberSort(sortMem.current, path, key, d);
    void kv.setItem("diablo.files.sort.v1", JSON.stringify(sortMem.current)).catch(() => undefined);
  };
  const loadToken = useRef(0);
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    (p: string, keep = false) => {
      const token = ++loadToken.current;
      setLoading(true);
      void browseAsync(p, hidden).then((r) => {
        if (token !== loadToken.current) return; // a newer folder was asked for meanwhile
        setLoading(false);
        if (r.ok) {
          setItems(r.items);
          setPath(r.path);
          setError("");
          if (r.path) setRecents((cur) => { const n = pushRecent(cur, r.path); void saveRecents(n); return n; });
          const s = sortFor(sortMem.current, r.path);
          setSort(s.key);
          setDesc(s.desc);
        } else setError(r.error);
        if (keep && r.ok) {
          // The same folder again (an operation finished): what you ticked stays ticked, minus files that are gone.
          const here = new Set(r.items.map((x) => x.path));
          setSelected((cur) => cur.filter((x) => here.has(x) || foundPaths.current.has(x)));
          if (foundQuery.current.length >= 2) void search(foundQuery.current, r.path).then((f) => { if (token === loadToken.current) setFound(f); });
        } else {
          setSelected([]);
          setQuery("");
          setFound(null);
        }
      });
    },
    [hidden],
  );

  useEffect(() => {
    if (access) {
      load(path);
      refreshNumbers();
      setVolumes(storageVolumes());
      // The saved list shows at once; it is brought up to date quietly afterwards (new files now, a full walk only when 6 hours old).
      setStats(categoryStats());
      setTimeout(() => setLargeBytes(sumBytes(categoryFiles("any", "size", 0, 300, LARGE_BYTES).items)), 400);
      void catchUp().then((changed) => {
        if (!changed) return;
        setStats(categoryStats());
        setLargeBytes(sumBytes(categoryFiles("any", "size", 0, 300, LARGE_BYTES).items));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access, hidden]);

  useEffect(() => {
    void loadFavorites().then(setFavs);
    void loadGrid().then(setGrid);
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setAccess(hasAccess());
    });
    return () => sub.remove();
  }, []);

  const goUp = useCallback((): boolean => {
    if (viewer) {
      setViewer(null);
      return true;
    }
    if (editor) {
      setEditor(null);
      return true;
    }
    if (pwAsk) {
      setPwAsk(null);
      return true;
    }
    if (docView) {
      setDocView(null);
      return true;
    }
    if (wifi || detailsPath) {
      setWifi(false);
      setDetailsPath(null);
      return true;
    }
    if (batch || more) {
      setBatch(false);
      setMore(false);
      return true;
    }
    if (page === "dups") {
      setDupSel([]);
      setPage("storage");
      return true;
    }
    if (page === "storage" || page === "recycle" || page === "history" || page === "cleanup" || page === "apks" || page === "backup" || page === "vault" || page === "appsizes") {
      setPage("home");
      return true;
    }
    if (page === "home") return false;
    if (selected.length) {
      setSelected([]);
      return true;
    }
    if (lens && album && !lensQuery) {
      setAlbum(null);
      return true;
    }
    if (lens && (lensSearch || lensQuery)) {
      setLensSearch(false);
      setLensQuery("");
      return true;
    }
    if (lens) {
      setLens(null);
      setFound(null);
      setPage(lens.from);
      return true;
    }
    if (found) {
      setFound(null);
      setQuery("");
      return true;
    }
    if (path) {
      load(parentOf(path));
      return true;
    }
    setPage("home");
    return true;
  }, [page, selected.length, found, lens, lensSearch, lensQuery, path, load, editor, batch, more, viewer, wifi, detailsPath, docView, pwAsk, album]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!goUp()) onClose();
      return true;
    });
    return () => sub.remove();
  }, [goUp, onClose]);

  foundPaths.current = new Set((found ?? []).map((x) => x.path));
  foundQuery.current = found ? query.trim() : "";
  const lensBase = lens ? (lens.kind === "static" ? found : lensAll) : null;
  const lensHits = useMemo(() => {
    const q = lensQuery.trim().toLowerCase();
    if (!lens || !q) return null;
    return (lensBase ?? found ?? []).filter((i) => i.name.toLowerCase().includes(q));
  }, [lens, lensQuery, lensBase, found]);
  const shown = useMemo(() => (lens && lensHits ? lensHits : lens && found ? (lensDesc ? [...(album ? inAlbum(found, album) : found)].reverse() : album ? inAlbum(found, album) : found) : (found ? sortItems(filterItems(found, ""), sort, desc) : hiddenLast(sortItems(filterItems(items, query), sort, desc)))), [items, found, query, sort, desc, lens, lensHits, album, lensDesc]);
  /** How a whole category (Images, Videos ...) is arranged right now. Searching always shows the plain list. */
  const lensMode: ViewMode = lens?.plain ? modeFor(viewModes, lens.kind) : "list";
  const galleryOn = !!lens && !!lens.plain && !lensHits && !!found && lensMode !== "list";
  const chooseMode = (m: ViewMode) => {
    if (!lens) return;
    const next = { ...viewModes, [lens.kind]: m };
    setViewModes(next);
    setAlbum(null);
    void saveViewModes(next);
  };
  const galleryThumb = (i: FileItem, size: number, radius: number) => {
    const k = kindOf(i);
    // Ask for a picture as sharp as the screen can show it (a whole number of 64 px steps, between 256 and 512).
    const px = Math.min(512, Math.max(256, Math.ceil(PixelRatio.getPixelSizeForLayoutSize(size) / 64) * 64));
    return k === "image" || k === "video" ? (
      <Thumb item={i} kind={k} px={px} fallbackSize={Math.min(52, Math.floor(size / 2))} style={{ backgroundColor: "#F0EEE9", borderRadius: radius, height: size, width: size }} />
    ) : (
      <View style={{ alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: radius, height: size, justifyContent: "center", width: size }}>
        <FileIcon kind={k} size={52} />
      </View>
    );
  };
  const galleryIcon = (i: FileItem, size: number) => <FileIcon kind={kindOf(i)} size={size} />;
  const albumMenu = (a: Album) =>
    appAlert(a.name, `${a.count.toLocaleString()} files`, [
      { text: pins.includes(a.path) ? "Unpin from the top" : "Pin to the top", onPress: () => pinFolder(a.path) },
      { text: "Select all in this folder", onPress: () => setSelected((cur) => [...new Set([...cur, ...a.items.map((x) => x.path)])]) },
      { text: "Cancel", style: "cancel" },
    ]);
  const byPath = (p: string) => (found ?? items).find((i) => i.path === p);
  const dupBytes = dupGroups ? reclaimable(dupGroups).bytes : null;

  const importToNotes = (i: FileItem) => void runNoteImport([{ uri: fileUriFor(i.path), name: i.name, size: i.size }], (t) => setNote(t ?? ""));
  /** The old tap: the in-app editor for text files, another app for the rest. */
  const openPlain = (i: FileItem) => {
    if (isEditable(i.name)) return openEditor(i);
    const r = openItem(i.path, false);
    if (!r.ok) setNote(r.error ?? "No app on the phone can open that.");
  };
  const open = (i: FileItem) => {
    if (selected.length) return setSelected(toggleIn(selected, i.path));
    if (i.dir) return load(i.path);
    if (pick) return pick(i);
    if (isNoteFile(i.name)) {
      appAlert(i.name, "What would you like to do with this file?", [
        { text: "Import into notes", onPress: () => importToNotes(i) },
        { text: isEditable(i.name) ? "Open here" : "Open with another app", onPress: () => openPlain(i) },
        { text: "Cancel", style: "cancel" },
      ]);
      return;
    }
    if (isArchive(i.name)) {
      appAlert(i.name, "What would you like to do with this archive?", [
        { text: "Unzip here", onPress: () => void unzipHere(i.path) },
        ...(/\.zip$/i.test(i.name) ? [{ text: "Import into notes", onPress: () => importToNotes(i) }] : []),
        { text: "Look inside", onPress: () => setArchive({ path: i.path, name: i.name, password: "" }) },
        { text: "Other app", onPress: () => void openItem(i.path, false) },
        { text: "Cancel", style: "cancel" },
      ]);
      return;
    }
    if (isEditable(i.name)) return openEditor(i);
    if (docKind(i.name)) return setDocView({ path: i.path, name: i.name });
    const vk = kindOf(i);
    if (vk === "image" || vk === "video" || vk === "audio") {
      const sib = shown.filter((x) => !x.dir && kindOf(x) === vk);
      const at = Math.max(0, sib.findIndex((x) => x.path === i.path));
      const from = Math.max(0, at - 1000);
      const win = sib.slice(from, at + 1001);
      setViewer({ items: win.map((x) => ({ path: x.path, name: x.name })), index: at - from });
      return;
    }
    const r = openItem(i.path, false);
    if (!r.ok) setNote(r.error ?? "No app on the phone can open that.");
  };

  const unzipHere = async (p: string, password = "") => {
    setBusy(true);
    // A progress bar with a cancel icon, like copy and move: the phone reports how far the unzip has got.
    let watching = true;
    setJob({ status: null, handle: { cancel: () => { nativeJson("archiveCancel"); }, done: Promise.resolve({ ok: true, text: "", result: {}, id: "" }) }, cancelling: false });
    void (async () => {
      while (watching) {
        const st = nativeJson("archiveProgress");
        if (st.ok && st.data && (st.data as { state?: string }).state === "running") { const s = st.data as unknown as JobStatus; setJob((j) => (j ? { ...j, status: s } : j)); }
        await new Promise((res) => setTimeout(res, 330));
      }
    })();
    const r = await unzipItem(p, password);
    watching = false;
    setJob(null);
    setBusy(false);
    if (!r.ok && (r.error === "password_needed" || r.error === "wrong_password")) {
      setPwAsk({ kind: "unpack", paths: [p], error: r.error === "wrong_password" ? "That password did not work." : undefined });
      return;
    }
    const text = r.ok ? `Unzipped ${Number(r.data?.files ?? 0)} file${Number(r.data?.files ?? 0) === 1 ? "" : "s"} into the folder “${String(r.data?.path ?? "").split("/").pop()}”.` : r.error ?? "That did not work.";
    setNote(text);
    if (r.ok) {
      const list = await loadOps();
      setOps(list);
      if (list[0] && list[0].kind === "unzip") setUndo({ text, opId: list[0].id });
    }
    refreshHere();
  };

  const zipProtected = async (paths: string[], password: string) => {
    setBusy(true);
    const r = await zipWithPassword(paths, password);
    setBusy(false);
    setNote(r.ok ? `Made the protected zip “${String(r.data?.path ?? "").split("/").pop()}”. Keep the password safe: it cannot be recovered.` : r.error ?? "That did not work.");
    refreshHere();
  };

  const sevenZip = async (paths: string[]) => {
    setBusy(true);
    const r = await sevenZipPaths(paths);
    setBusy(false);
    setNote(r.ok ? `Made “${String(r.data?.path ?? "").split("/").pop()}” with ${Number(r.data?.files ?? 0)} file${Number(r.data?.files ?? 0) === 1 ? "" : "s"}.` : r.error ?? "That did not work.");
    refreshHere();
  };

  /** Takes the picked entries (or everything) out of the archive that is open. */
  const extractFrom = async (a: { path: string; password: string }, names: string[]) => {
    setBusy(true);
    const r = names.length ? await unpackSelected(a.path, names, a.password) : await unzipItem(a.path, a.password);
    setBusy(false);
    const n = Number(r.data?.files ?? 0);
    setNote(r.ok ? `Unzipped ${n} file${n === 1 ? "" : "s"} into the folder “${String(r.data?.path ?? "").split("/").pop()}”.` : r.error ?? "That did not work.");
    if (r.ok) setArchive(null);
    refreshHere();
  };

  const zipChoice = (paths: string[]) => {
    appAlert("Zip", "Make a normal zip, or one that needs a password to open?", [
      { text: "Normal zip", onPress: () => void zip(paths) },
      { text: "7z (smaller)", onPress: () => void sevenZip(paths) },
      { text: "With a password", onPress: () => setPwAsk({ kind: "zip", paths }) },
      { text: "Cancel", style: "cancel" },
    ]);
  };


  const openEditor = (i: { path: string; name: string }) => {
    const r = readText(i.path);
    if (!r.ok) return setNote(r.error ?? "That file could not be opened.");
    setEditor({ path: i.path, name: i.name, text: r.text });
  };

  const newTextFile = () =>
    askName("New text file", "Notes.txt", "Create", (name) => {
      const r = createText(path, name.trim());
      if (!r.ok) return setNote(r.error ?? "That did not work.");
      refreshHere();
      openEditor({ path: String(r.data?.path), name: String(r.data?.path).split("/").pop() ?? name });
    });

  const calcSizes = async () => {
    const dirs = items.filter((i) => i.dir);
    if (!dirs.length) return setNote("There are no folders here.");
    setBusy(true);
    setNote("Adding up folder sizes…");
    for (const d of dirs) {
      const r = await folderSize(d.path);
      if (r) setItems((cur) => cur.map((x) => (x.path === d.path ? { ...x, size: r.bytes } : x)));
    }
    setBusy(false);
    setNote("Folder sizes are shown. Sort by Size to see the biggest folders first.");
    chooseSort("size", true);
  };

  /** Pins or unpins one file or folder, so it is one tap away in the Pinned and recent list. */
  const togglePin = (i: FileItem) => {
    const next = toggleFavorite(favs, i.path, i.dir);
    setFavs(next);
    void saveFavorites(next);
    setNote(isFavorite(next, i.path) ? `Pinned “${i.name}”.` : `Unpinned “${i.name}”.`);
  };
  const openPinned = (f: Favorite) => {
    setDrawer(false);
    if (f.dir === false) {
      const known = byPath(f.path);
      open(known ?? { path: f.path, name: f.path.slice(f.path.lastIndexOf("/") + 1), dir: false, size: 0 });
    } else goFolder(f.path);
  };

  const toggleFav = () => {
    const next = toggleFavorite(favs, path);
    setFavs(next);
    void saveFavorites(next);
    setNote(isFavorite(next, path) ? "Added to favorites on the home page." : "Removed from favorites.");
  };

  const applyBatch = async (o: RenameOptions) => {
    setBatch(false);
    setBusy(true);
    const r = await renameMany(sel.map((s) => ({ path: s.path, name: s.name, modified: s.modified })), o, items.map((i) => i.name));
    setBusy(false);
    setNote(r.text);
    refreshHere();
  };

  const refreshHere = () => {
    if (lens?.kind === "static") {
      refreshNumbers();
      return;
    }
    if (lens) openLens(lens, true);
    else load(path, true);
    refreshNumbers();
  };

  /** The small refresh icon: reads whatever page is showing again, including the counts on the home page. */
  const refreshPage = () => {
    setVolumes(storageVolumes());
    refreshNumbers();
    if (page === "files") refreshHere();
    else if (page === "apks") goApks(false);
    else if (page === "cleanup") goCleanup();
    else if (page === "dups") { setDupGroups(null); goDups(); }
    void refreshNow(8000).then(() => setStats(categoryStats()));
  };

  const loadApks = async (): Promise<ApkRow[]> => {
    const r = categoryFiles("apk", "date", 0, 300);
    const info = await apkInfo(r.items.map((x) => x.path));
    return mergeApkInfo(r.items, info);
  };
  const goApks = (selectOld = false) => {
    setPage("apks");
    setApkSel([]);
    setApkRows(null);
    void loadApks().then((rows) => {
      setApkRows(rows);
      if (selectOld) setApkSel(rows.filter(isRedundant).map((x) => x.path));
    });
  };
  const installApk = (p: string) => {
    if (!canInstallApks()) return openInstallSettings();
    const r = openItem(p, false);
    if (!r.ok) setNote(r.error ?? "It could not be opened.");
  };
  const deleteApks = () =>
    appAlert("Delete?", `${apkSel.length} install file${apkSel.length === 1 ? "" : "s"} will go to the recycle folder, where they stay for 30 days.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void (async () => {
            const { gone, opId } = await trashMany(apkSel);
            setApkRows((cur) => (cur ?? []).filter((x) => !gone.includes(x.path)));
            setApkSel([]);
            const text = `Moved ${gone.length} to the recycle folder.`;
            setNote(text);
            if (opId && gone.length) { setOps(await loadOps()); setUndo({ text, opId }); }
            refreshNumbers();
          })();
        },
      },
    ]);
  const onCat = (id: CategoryId) => (id === "apk" ? goApks() : goCategory(id));

  const openStatic = (title: string, list: FileItem[]) => {
    setLens({ title, kind: "static", sort: "date", minBytes: 0, sinceDays: 0, total: list.length, from: "cleanup" });
    setFound(list);
    setSelected([]);
    setPage("files");
  };

  const goCleanup = () => {
    setPage("cleanup");
    setChecking(true);
    setCleanIn(EMPTY_CLEAN);
    cleanLists.current = {};
    const lists = cleanLists.current;
    const part = (items: FileItem[], total: number) => ({ count: total, bytes: sumBytes(items) });
    void (async () => {
      await prepareIndex(8000);
      const vids = categoryFiles("video", "size", 0, 300, LARGE_BYTES, 0, VIDEO_DAYS);
      const dls = categoryFiles("any", "size", 0, 300, 0, 0, DOWNLOAD_DAYS, "Download");
      const shots = [categoryFiles("image", "date", 0, 300, 0, 0, SCREENSHOT_DAYS, "Pictures/Screenshots"), categoryFiles("image", "date", 0, 300, 0, 0, SCREENSHOT_DAYS, "DCIM/Screenshots")];
      lists.videos = vids.items;
      lists.downloads = dls.items;
      lists.screenshots = [...shots[0].items, ...shots[1].items];
      setCleanIn((c) => ({ ...c, oldVideos: part(vids.items, vids.total), oldDownloads: part(dls.items, dls.total), oldScreenshots: part(lists.screenshots, shots[0].total + shots[1].total) }));
      const rows = await loadApks();
      const old = rows.filter(isRedundant);
      lists.apks = old;
      setCleanIn((c) => ({ ...c, apks: { count: old.length, bytes: sumBytes(old) } }));
      const junk = await junkScan();
      if (junk) {
        lists.junk = [...junk.temp, ...junk.thumbs, ...junk.zero];
        lists.empty = junk.empty;
        setCleanIn((c) => ({ ...c, junk: { count: junk.temp.length + junk.thumbs.length, bytes: junk.tempBytes + junk.thumbBytes }, emptyFolders: junk.empty.length + junk.zero.length }));
      }
      const groups = await duplicateGroups();
      setDupGroups(groups);
      const rc = reclaimable(groups);
      setCleanIn((c) => ({ ...c, dupCount: rc.extras.length, dupBytes: rc.bytes }));
      setChecking(false);
    })();
  };
  const onCleanCard = (c: CleanupCard) => {
    if (c.id === "duplicates") return goDups();
    if (c.id === "apks") return goApks(true);
    if (c.id === "empty") return openStatic(c.title, [...(cleanLists.current.empty ?? []), ...(cleanLists.current.zero ?? [])]);
    openStatic(c.title, cleanLists.current[c.id] ?? []);
  };

  // A "lens" is a list of files of one kind from anywhere on the phone (Images, Recent files, Large files…).
  /** The Audio category: read from the saved index off the main thread, outside the folders you hid (WhatsApp from the start). */
  const openAudioLens = async (l: Omit<Lens, "total"> | Lens, keepPage: boolean) => {
    const token = ++lensLoad.current;
    if (!keepPage) {
      setAlbum(null); setLensDesc(false); setSelected([]); setQuery(""); setLensSearch(false); setLensQuery(""); setFound([]);
      showHiddenAudio.current = false;
    }
    setLensAll(null);
    setLens({ ...l, total: 0 });
    if (!keepPage) setPage("files");
    const rules = showHiddenAudio.current ? [] : await loadHidden();
    const r = await loadSongs(l.sort === "size" ? "size" : l.sort === "name" ? "name" : "new", rules, (part) => { if (token === lensLoad.current) setFound(part); });
    if (token !== lensLoad.current) return;
    setFound(r.items);
    setLens((cur) => (cur ? { ...cur, total: r.total } : cur));
    setHiddenAudio(showHiddenAudio.current ? 0 : Math.max(0, r.all - r.total));
  };
  const openLens = (l: Omit<Lens, "total"> | Lens, keepPage = false) => {
    if (l.kind === "audio" && l.plain) { void openAudioLens(l, keepPage); return; }
    // A long list being started over while you are in it is worth a line in the Activity log (numbers only), so it can be traced.
    if (lens && keepPage && lens.kind === l.kind && lens.sort === l.sort && (found?.length ?? 0) > 600) void logActivity({ tool: "smoothness", cat: "other", summary: `A list of ${found?.length} files was reloaded from the top (${l.sort})` });
    const first = categoryFiles(l.kind, l.sort, 0, 300, l.minBytes, l.sinceDays);
    setLens({ ...l, total: first.total });
    if (!keepPage) { setAlbum(null); setLensDesc(false); }
    setFound(first.items);
    const token = ++lensLoad.current;
    if (l.plain && first.total > first.items.length) {
      // The whole category is read in the background in big pieces (off the main thread, so scrolling is never blocked and a fast
      // scroll or the glider can reach everything within moments). The list is never reloaded from the top while you scroll.
      let shownAt = Date.now();
      // Pieces are put on screen only while your finger is still (and not more than once a second), so the list never changes under your finger; the last piece always arrives.
      void loadCategoryAll(l.kind, l.sort, (part) => { if (token === lensLoad.current && calm(900) && Date.now() - shownAt > 1000) { shownAt = Date.now(); setFound(part); } }, () => token === lensLoad.current, first.items).then((all) => {
        if (token === lensLoad.current) setFound(all);
      });
    } else if (!l.plain) {
      // Come back to how far you had loaded with "More", so your place can be reached.
      void savedPosition(`lensn:${l.title}`).then((n) => {
        if (n > 200) setFound(categoryFiles(l.kind, l.sort, 0, Math.min(n, 3000), l.minBytes, l.sinceDays).items);
      });
    }
    const r = first;
    if (!keepPage) {
      setSelected([]);
      setQuery("");
      setLensSearch(false);
      setLensQuery("");
    } else if (!l.plain) setSelected((cur) => cur.filter((x) => r.items.some((i) => i.path === x) || (lensAll ?? []).some((i) => i.path === x)));
    setLensAll(null);
    if (!keepPage) setPage("files");
  };
  useEffect(() => {
    if (lens && found && found.length > 200) rememberPosition(`lensn:${lens.title}`, found.length);
  }, [lens, found]);
  const moreLens = () => {
    if (!lens || !found) return;
    const r = categoryFiles(lens.kind, lens.sort, found.length, 200, lens.minBytes, lens.sinceDays);
    setFound([...found, ...r.items]);
  };
  const goCategory = (id: CategoryId) => openLens({ plain: true, title: categoryLabel(id), kind: id, sort: "date", minBytes: 0, sinceDays: 0, from: page });
  const goFolder = (p: string) => {
    setLens(null);
    setPage("files");
    load(p);
  };
  const goDups = () => {
    setPage("dups");
    if (dupGroups || dupLoading) return;
    setDupLoading(true);
    void duplicateGroups().then((g) => {
      setDupGroups(g);
      setDupLoading(false);
    });
  };
  const deleteDups = () => {
    appAlert("Delete?", `${dupSel.length} file${dupSel.length === 1 ? "" : "s"} will go to the recycle folder, where they stay for 30 days.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void (async () => {
            const { gone, opId } = await trashMany(dupSel);
            setDupGroups((gs) => (gs ?? []).map((g) => ({ ...g, files: g.files.filter((f) => !gone.includes(f.path)) })).filter((g) => g.files.length > 1));
            setDupSel([]);
            const text = `Moved ${gone.length} to the recycle folder.`;
            setNote(text);
            if (opId && gone.length) { setOps(await loadOps()); setUndo({ text, opId }); }
            refreshNumbers();
          })();
        },
      },
    ]);
  };

  /** Runs a copy, move or zip as a background job with a progress bar, a Cancel button and an Undo bar afterwards. */
  const startJob = async (kind: JobKind, paths: string[], dest: string, policy: Policy) => {
    const handle = runJob(kind, paths, dest, policy, (status) => setJob((j) => (j ? { ...j, status } : j)));
    setJob({ status: null, handle, cancelling: false });
    const r = await handle.done;
    setJob(null);
    setNote(r.text);
    if (r.ok) {
      const ops = await loadOps();
      setOps(ops);
      const last = ops[0];
      if (last && !last.undone && last.pairs.length > 0) setUndo({ text: r.text, opId: last.id });
    }
    refreshHere();
  };

  const paste = async () => {
    if (!clip) return;
    const c = clip;
    setClip(null);
    const names = await findConflicts(c.paths, path, c.kind === "move");
    if (!names.length) return void startJob(c.kind, c.paths, path, "keep");
    const q = conflictText(names, c.kind);
    appAlert(q.title, q.message, [
      { text: "Cancel", style: "cancel", onPress: () => setClip(c) },
      { text: "Skip", onPress: () => void startJob(c.kind, c.paths, path, "skip") },
      { text: "Keep both", onPress: () => void startJob(c.kind, c.paths, path, "keep") },
      { text: "Replace", style: "destructive", onPress: () => void startJob(c.kind, c.paths, path, "replace") },
    ]);
  };

  const askName = (title: string, initial: string, ok: string, run: (v: string) => void) => {
    setPromptText(initial);
    setPrompt({ title, initial, ok, run });
  };

  const newFolder = () =>
    askName("New folder", "", "Create", (name) => {
      if (!validName(name)) return setNote("That name is not allowed.");
      const r = makeFolder(path, name.trim());
      setNote(r.ok ? `Created “${name.trim()}”.` : r.error ?? "That did not work.");
      refreshHere();
    });

  const rename = (i: FileItem) =>
    askName("Rename", i.name, "Rename", (name) => {
      if (!validName(name)) return setNote("That name is not allowed.");
      const r = renameItem(i.path, name.trim());
      setNote(r.ok ? "Renamed." : r.error ?? "That did not work.");
      refreshHere();
    });

  const zip = async (paths: string[]) => startJob("zip", paths, path, "keep");

  // Deleting is the one action that always asks first. Files go to the recycle folder and stay for 30 days.
  const remove = (paths: string[], then?: () => void) => {
    const what = paths.length === 1 ? `“${paths[0].split("/").pop()}”` : `${paths.length} items`;
    appAlert("Delete?", `${what} will go to the recycle folder, where it stays for 30 days.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void (async () => {
            const { gone, opId } = await trashMany(paths);
            const text = `Moved ${gone.length} to the recycle folder.`;
            setNote(text);
            if (opId && gone.length) {
              setOps(await loadOps());
              setUndo({ text, opId });
            }
            if (lens?.kind === "static") setFound((cur) => (cur ? cur.filter((i) => !gone.includes(i.path)) : cur));
            setSelected([]);
            refreshHere();
            then?.();
          })();
        },
      },
    ]);
  };

  const details = (i: FileItem) => setDetailsPath(i.path);

  const runSearch = () => {
    if (query.trim().length < 2) return;
    setBusy(true);
    void search(query.trim(), path)
      .then((r) => {
        setFound(r);
        setSelected([]);
      })
      .finally(() => setBusy(false));
  };

  const showRecycle = () => {
    setRecycle(listRecycle());
    setPage("recycle");
  };
  const showHistory = async () => {
    setOps(await loadOps());
    setPage("history");
  };

  const sel = selected.map(byPath).filter(Boolean) as FileItem[];
  /** Hands files and folders to the send sheet (folders are opened up so every file inside goes, keeping its folders). */
  const sendItems = (list: Array<{ path: string; name: string; dir: boolean; size: number; modified?: number }>, done?: () => void) => {
    if (!onSend) return;
    const r = expandForSend(list);
    if (!r.files.length) return setNote("There is nothing to send in that.");
    done?.();
    setSelected([]);
    if (r.truncated) setNote("Only the first 5000 files will be sent.");
    onSend(r.files);
  };
  const sendPaths = (paths: string[], done?: () => void) =>
    sendItems(
      paths.map((p) => {
        const known = byPath(p);
        return known ?? { path: p, name: p.slice(p.lastIndexOf("/") + 1), dir: false, size: 0 };
      }),
      done,
    );
  const single = sel.length === 1 ? sel[0] : null;
  const title = lens && page === "files" ? lens.title : page === "cleanup" ? "Free up space" : page === "apks" ? "Install files" : page === "backup" ? "Back up apps" : page === "vault" ? "Private vault" : page === "appsizes" ? "What each app uses" : page === "recycle" ? "Recycle folder" : page === "history" ? "Recent actions" : page === "storage" ? "Manage storage" : page === "dups" ? "Duplicate files" : page === "home" || !path ? "Files" : path.split("/").pop();

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={styles.panel}>
      <ScreenFade />
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => { if (!goUp()) onClose(); }} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
          </Pressable>
          <View style={{ flex: 1 }}>
            {page === "files" && !lens ? null : (
              <>
                <Text numberOfLines={1} style={styles.title}>{title}</Text>
                {(page === "home") && space ? <Text style={styles.hint}>{formatBytes(space.free)} free of {formatBytes(space.total)}</Text> : null}
              </>
            )}
          </View>
          {access && (page === "files" || page === "home" || page === "apks" || page === "cleanup" || page === "dups") ? <ToolBtn icon="refresh" label="Refresh" onPress={refreshPage} /> : null}
          {page === "files" && !lens && access ? (
            <>
              <ToolBtn icon="bookmarks" label="Pinned and recent" onPress={() => setDrawer(true)} />
              <ToolBtn icon="search" label="Search" onPress={() => setUsearch(true)} />
              <ToolBtn icon="more-vert" label="More" onPress={() => setMore(true)} />
            </>
          ) : page === "files" && lens && access ? (
            <ToolBtn icon="search" label="Search in this list" onPress={() => setLensSearch((v) => !v)} />
          ) : page === "home" && access ? (
            <>
              <ToolBtn icon="search" label="Search" onPress={() => setUsearch(true)} />
              <ToolBtn icon="more-vert" label="More" onPress={() => setMore(true)} />
            </>
          ) : null}
        </View>

        {!canUseFiles() ? (
          <Text style={styles.hint}>This version of the app cannot open files yet.</Text>
        ) : !access ? (
          <View style={styles.card}>
            <Text style={styles.value}>Diablo needs one switch to see your files</Text>
            <Text style={styles.hint}>Android asks you to allow “access to manage all files” for Diablo AI. Other apps’ private data always stays locked by Android.</Text>
            <Pressable accessibilityRole="button" onPress={openAccessSettings} style={styles.primary}>
              <Text style={styles.primaryText}>Open the switch</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setAccess(hasAccess())} style={styles.secondary}>
              <Text style={styles.secondaryText}>I switched it on</Text>
            </Pressable>
          </View>
        ) : page === "home" ? (
          <HomePage
            stats={stats}
            space={space}
            onCategory={onCat}
            volumes={volumes}
            onVolume={goFolder}
            onCleanup={goCleanup}
            onWifi={() => setWifi(true)}
            onBackup={() => setPage("backup")}
            onVault={() => setPage("vault")}
            onRecent={() => openLens({ title: "Recent files", kind: "any", sort: "date", minBytes: 0, sinceDays: 30, from: "home" })}
            onAll={() => openLens({ title: "All files", kind: "any", sort: "name", minBytes: 0, sinceDays: 0, from: "home" })}
            onDownloads={() => goFolder("Download")}
            onStorage={() => setPage("storage")}
            onBrowse={() => goFolder("")}
            onRecycle={showRecycle}
            onHistory={() => void showHistory()}
            favs={favs.filter((f) => f.dir !== false)}
            onFav={goFolder}
            folders={topFolders(rootDirs, favs.filter((f) => f.dir !== false))}
          />
        ) : page === "storage" ? (
          <StoragePage
            stats={stats}
            space={space}
            volumes={volumes}
            largeBytes={largeBytes}
            dupBytes={dupBytes}
            loadingDups={dupLoading}
            onCategory={onCat}
            onLarge={() => openLens({ title: "Large files", kind: "any", sort: "size", minBytes: LARGE_BYTES, sinceDays: 0, from: "storage" })}
            onDups={goDups}
            onApps={() => setPage("appsizes")}
          />
        ) : page === "cleanup" ? (
          <CleanupPage cards={cleanupCards(cleanIn)} checking={checking} onCard={onCleanCard} />
        ) : page === "backup" ? (
          <BackupPage onOpenFolder={goFolder} />
        ) : page === "vault" ? (
          <VaultPage pending={vaultPending} onPendingDone={() => setVaultPending(null)} onNote={setNote} onRefresh={refreshHere} />
        ) : page === "appsizes" ? (
          <AppSizesPage />
        ) : page === "apks" ? (
          <ApksPage rows={apkRows} selected={apkSel} allowed={canInstallApks()} onToggle={(p) => setApkSel(toggleIn(apkSel, p))} onInstall={installApk} onSelectOld={() => setApkSel((apkRows ?? []).filter(isRedundant).map((x) => x.path))} onDelete={deleteApks} onAllow={openInstallSettings} onSend={onSend ? (paths) => sendPaths(paths) : undefined} />
        ) : page === "dups" ? (
          <DuplicatesPage
            groups={dupGroups}
            selected={dupSel}
            onToggle={(p) => setDupSel(toggleIn(dupSel, p))}
            onSelectExtras={() => setDupSel(dupGroups ? reclaimable(dupGroups).extras.map((e) => e.path) : [])}
            onDelete={deleteDups}
          />
        ) : page === "recycle" ? (
          <ScrollView>
            <Text style={styles.hint}>Deleted files stay here for 30 days. Restore puts one back; the bin button deletes it for good.</Text>
            {recycle.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  appAlert("Empty the recycle folder?", `${recycle.length} item${recycle.length === 1 ? "" : "s"} will be deleted for good. This cannot be undone.`, [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Empty",
                      style: "destructive",
                      onPress: () => {
                        const x = emptyRecycle();
                        setNote(x.ok ? "The recycle folder is empty." : x.error ?? "That did not work.");
                        setRecycle(listRecycle());
                      },
                    },
                  ])
                }
                style={[styles.chip, { alignSelf: "flex-start", marginVertical: 8 }]}
              >
                <Text style={[styles.chipText, { color: "#B4233C" }]}>Empty recycle folder</Text>
              </Pressable>
            ) : null}
            {recycle.length === 0 ? <Text style={[styles.hint, { marginTop: 16 }]}>Nothing here.</Text> : null}
            {recycle.map((r) => (
              <View key={r.name} style={styles.row}>
                <MaterialIcons name="delete-outline" size={24} color="#77736D" />
                <View style={styles.rowText}>
                  <Text numberOfLines={2} style={styles.value}>{recycleTitle(r.name)}</Text>
                  <Text style={styles.hint}>{formatBytes(r.size)}{recycleFolder(r.origin) ? ` · from ${recycleFolder(r.origin)}` : ""}</Text>
                  <Text style={styles.hint}>{recycleWhen(r.modified, Date.now())}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const x = restoreItem(r.name);
                    setNote(x.ok ? "Put it back." : x.error ?? "That did not work.");
                    setRecycle(listRecycle());
                  }}
                  style={styles.chip}
                >
                  <Text style={styles.chipText}>Restore</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${recycleTitle(r.name)} for good`}
                  hitSlop={8}
                  onPress={() =>
                    appAlert("Delete for good?", "This file will be gone for good and cannot be restored.", [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Delete",
                        style: "destructive",
                        onPress: () => {
                          const x = deleteRecycled(r.name);
                          setNote(x.ok ? "Deleted for good." : x.error ?? "That did not work.");
                          setRecycle(listRecycle());
                        },
                      },
                    ])
                  }
                  style={{ padding: 6 }}
                >
                  <MaterialIcons name="delete-forever" size={22} color="#B4233C" />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        ) : page === "history" ? (
          <ScrollView>
            <Text style={styles.hint}>Everything Diablo or you copied or moved. A move can be undone: the files go back where they were.</Text>
            {ops.length === 0 ? <Text style={[styles.hint, { marginTop: 16 }]}>Nothing yet.</Text> : null}
            {ops.map((o) => (
              <View key={o.id} style={styles.row}>
                <MaterialIcons name={o.kind === "copy" ? "content-copy" : "drive-file-move"} size={24} color="#77736D" />
                <View style={styles.rowText}>
                  <Text numberOfLines={2} style={styles.value}>{opSummary(o)}</Text>
                  <Text style={styles.hint}>{new Date(o.at).toLocaleString()}{o.undone ? " · undone" : ""}</Text>
                </View>
                {canUndo(o) ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={async () => {
                      setBusy(true);
                      const r = await undoOp(o.id);
                      setBusy(false);
                      setNote(r.text);
                      setOps(await loadOps());
                    }}
                    style={styles.chip}
                  >
                    <Text style={styles.chipText}>Undo</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </ScrollView>
        ) : (
          <>
            {lens && (lensSearch || lensQuery.length > 0) ? (
              <View style={styles.tools}>
                <View style={styles.search}>
                  <MaterialIcons name="search" size={20} color={LOOK.muted} />
                  <TextInput
                    value={lensQuery}
                    autoFocus={lensQuery.length === 0}
                    onChangeText={(t) => {
                      setLensQuery(t);
                      if (t.trim() && !lensAll && lens.kind !== "static") setLensAll(categoryFiles(lens.kind, lens.sort, 0, 5000, lens.minBytes, lens.sinceDays).items);
                    }}
                    returnKeyType="search"
                    placeholder={`Search in ${lens.title}`}
                    placeholderTextColor={LOOK.faint}
                    style={styles.searchInput}
                  />
                  {lensQuery ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setLensQuery("")} hitSlop={8}><MaterialIcons name="close" size={20} color={LOOK.muted} /></Pressable> : null}
                </View>
              </View>
            ) : null}
            {!lens && (searchOpen || query.length > 0 || found) ? (
            <View style={styles.tools}>
              <View style={styles.search}>
                <MaterialIcons name="search" size={20} color={LOOK.muted} />
                <TextInput
                  value={query}
                  autoFocus={searchOpen && query.length === 0}
                  onChangeText={(t) => {
                    setQuery(t);
                    if (found) setFound(null);
                  }}
                  onSubmitEditing={runSearch}
                  returnKeyType="search"
                  placeholder="Filter here · press search to look inside all subfolders"
                  placeholderTextColor={LOOK.faint}
                  style={styles.searchInput}
                />
              </View>
            </View>
            ) : null}

            {!lens ? (
            <View style={styles.pill}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ alignItems: "center" }}>
                {crumbs(path).map((c, i, a) => (
                  <View key={c.path || "root"} style={{ alignItems: "center", flexDirection: "row" }}>
                    <Pressable accessibilityRole="button" accessibilityLabel={c.label} onPress={() => load(c.path)} hitSlop={6}>
                      {i === 0 ? <MaterialIcons name="home" size={24} color={LOOK.soft} /> : <Text style={[styles.crumb, i === a.length - 1 && styles.crumbHere]}>{c.label}</Text>}
                    </Pressable>
                    {i < a.length - 1 ? <MaterialIcons name="chevron-right" size={20} color={LOOK.faint} /> : null}
                  </View>
                ))}
              </ScrollView>
              <Text style={styles.pillCount}>{shown.length.toLocaleString()} item{shown.length === 1 ? "" : "s"}</Text>
            </View>
            ) : null}

            <View style={styles.sortRow}>
              {lens && lens.kind !== "static"
                ? (["date", "size", "name"] as LensSort[]).map((k) => (
                    <Pressable key={k} accessibilityRole="button" onPress={() => openLens({ ...lens, sort: k }, true)} style={[styles.chip, lens.sort === k && styles.chipOn]}>
                      <Text style={lens.sort === k ? styles.chipTextOn : styles.chipText}>{k === "date" ? "Newest" : k === "size" ? "Biggest" : "Name"}</Text>
                    </Pressable>
                  ))
                : null}
              {lens?.kind === "audio" ? (
                <>
                  <Pressable accessibilityRole="button" accessibilityLabel="All songs" onPress={openSongs} style={[styles.chip, styles.iconChip]}>
                    <MaterialIcons name="library-music" size={20} color={LOOK.accent} />
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel="Your playlists" onPress={openLists} style={[styles.chip, styles.iconChip]}>
                    <MaterialIcons name="queue-music" size={20} color={LOOK.accent} />
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel="Hide folders" onPress={() => setFoldersOpen(true)} style={[styles.chip, styles.iconChip]}>
                    <MaterialIcons name="visibility-off" size={20} color={LOOK.accent} />
                  </Pressable>
                  {hiddenAudio > 0 || showHiddenAudio.current ? (
                    <Pressable accessibilityRole="button" onPress={() => { showHiddenAudio.current = !showHiddenAudio.current; openLens({ ...lens }, true); }} style={styles.chip}>
                      <Text style={styles.chipText}>{showHiddenAudio.current ? "Hide hidden" : `Hidden: ${hiddenAudio.toLocaleString()} · Show`}</Text>
                    </Pressable>
                  ) : null}
                </>
              ) : null}
              {lens?.plain && !lensHits ? (
                <>
                  <Pressable accessibilityRole="button" accessibilityLabel="Reverse the order" onPress={() => setLensDesc(!lensDesc)} style={[styles.iconChip, lensDesc && styles.chipOn]}>
                    <MaterialIcons name="swap-vert" size={20} color={lensDesc ? "#FFFFFF" : LOOK.soft} />
                  </Pressable>
                  <View style={{ flex: 1 }} />
                  {(["dates", "folders", "list"] as ViewMode[]).map((m) => (
                    <Pressable key={m} accessibilityRole="button" accessibilityState={{ selected: lensMode === m }} accessibilityLabel={m === "dates" ? "Show by date" : m === "folders" ? "Show by folder" : "Show as a list"} onPress={() => chooseMode(m)} style={[styles.iconChip, lensMode === m && styles.chipOn]}>
                      <MaterialIcons name={m === "dates" ? "calendar-today" : m === "folders" ? "folder" : "view-list"} size={20} color={lensMode === m ? "#FFFFFF" : LOOK.soft} />
                    </Pressable>
                  ))}
                </>
              ) : null}
              {!lens ? (
                <>
                  <Pressable accessibilityRole="button" accessibilityLabel="Switch between list and grid" onPress={() => { setGrid(!grid); void saveGrid(!grid); }} style={styles.viewBtn}>
                    <Text style={styles.viewText}>{grid ? "Grid view" : "List view"}</Text>
                    <MaterialIcons name="arrow-drop-down" size={22} color={LOOK.ink} />
                  </Pressable>
                  <View style={{ flex: 1 }} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Change what the list is sorted by"
                    onPress={() => {
                      const at = SORTS.findIndex((x) => x.key === sort);
                      const next = SORTS[(at + 1) % SORTS.length];
                      chooseSort(next.key, next.key !== "name" && next.key !== "type");
                    }}
                    style={styles.viewBtn}
                  >
                    <MaterialIcons name="sort" size={20} color={LOOK.soft} />
                    <Text style={styles.sortText}>{SORTS.find((x) => x.key === sort)?.label ?? "Name"}</Text>
                  </Pressable>
                  <View style={styles.sortDivider} />
                  <Pressable accessibilityRole="button" accessibilityLabel="Reverse the order" onPress={() => chooseSort(sort, !desc)} style={styles.viewBtn}>
                    <MaterialIcons name={desc ? "arrow-downward" : "arrow-upward"} size={20} color={LOOK.soft} />
                  </Pressable>
                </>
              ) : null}
              {query.trim().length >= 2 && !found ? (
                <Pressable accessibilityRole="button" onPress={runSearch} style={[styles.chip, styles.chipOn]}>
                  <Text style={styles.chipTextOn}>Search all subfolders</Text>
                </Pressable>
              ) : null}
            </View>
            {lens?.plain && !lensHits ? (
              <View style={styles.countRow}>
                {album ? (
                  <Pressable accessibilityRole="button" accessibilityLabel="Back to all folders" onPress={() => setAlbum(null)} hitSlop={8}>
                    <MaterialIcons name="arrow-back" size={20} color={LOOK.accent} />
                  </Pressable>
                ) : null}
                <Text numberOfLines={1} style={[styles.hint, { flex: 1 }]}>
                  {album
                    ? `${album.split("/").pop() || "Phone"} · ${(found ? inAlbum(found, album).length : 0).toLocaleString()} files`
                    : `${lens.total.toLocaleString()} file${lens.total === 1 ? "" : "s"}${lensMode === "folders" && found ? ` · ${new Set(found.map((x) => parentOf(x.path))).size.toLocaleString()} folders` : ""}`}
                  {found && found.length < lens.total ? ` · loading ${found.length.toLocaleString()} of ${lens.total.toLocaleString()}…` : ""}
                </Text>
              </View>
            ) : lens && lensHits ? <Text style={styles.hint}>{lensHits.length ? `${lensHits.length.toLocaleString()} found` : "Nothing found."}</Text> : lens ? <Text style={styles.hint}>{lens.total.toLocaleString()} file{lens.total === 1 ? "" : "s"}{lens.minBytes ? ` of 100 MB or more · ${formatBytes(sumBytes(found ?? []))} shown` : ""}</Text> : found ? <Text style={styles.hint}>{found.length ? `Found ${found.length}${found.length >= 100 ? "+" : ""} in this folder and below.` : "Nothing found."}</Text> : null}
            {error ? <Text style={[styles.hint, { color: "#A31621" }]}>{error}</Text> : null}

            {galleryOn ? (
              <GalleryGrid
                mode={lensMode === "dates" ? "dates" : "folders"}
                items={found ?? []}
                album={album}
                width={width}
                selected={selected}
                onOpen={open}
                onToggle={(i) => setSelected(toggleIn(selected, i.path))}
                sort={lens?.sort === "size" ? "size" : lens?.sort === "name" ? "name" : "date"}
                reverse={lensDesc}
                pinned={pins}
                showRecent={!!lens && ["document", "apk", "archive", "other"].includes(lens.kind)}
                onAlbumMenu={albumMenu}
                icon={galleryIcon}
                onOpenAlbum={setAlbum}
                onToggleAlbum={(fs) => {
                  const paths = fs.map((x) => x.path);
                  const all = paths.every((x) => selected.includes(x));
                  setSelected(all ? selected.filter((x) => !paths.includes(x)) : [...new Set([...selected, ...paths])]);
                }}
                thumb={galleryThumb}
                listRef={listRef as never}
                listProps={{ onScroll: (e: never) => { scrollTick("Files"); resume.onScroll(e); }, scrollEventThrottle: resume.scrollEventThrottle, onContentSizeChange: resume.onContentSizeChange, onScrollBeginDrag: () => resume.userMoved(), style: { flex: 1 }, initialNumToRender: 12, windowSize: 7, removeClippedSubviews: true }}
                footer={null}
                empty={error ? null : <Text style={[styles.hint, { marginTop: 24, textAlign: "center" }]}>Nothing here.</Text>}
              />
            ) : (
            <FlatList
              key={grid ? "grid" : "list"}
              numColumns={grid ? 3 : 1}
              ref={listRef}
              // Every row has a height known in advance, so the list never guesses and never shifts while you scroll.
              getItemLayout={(_d, i) => { const len = grid ? fileCellHeight(Math.floor((width - 36) / 3), rowK) : fileRowHeight(rowK); return { length: len, offset: len * i, index: i }; }}
              onScrollBeginDrag={() => resume.userMoved()}
              onScroll={(e) => { scrollTick("Files"); resume.onScroll(e); jumpWatch.current(e as never, shown.length); }}
              scrollEventThrottle={resume.scrollEventThrottle}
              onContentSizeChange={resume.onContentSizeChange}
              data={shown}
              keyExtractor={(i) => i.path}
              style={{ flex: 1 }}
              initialNumToRender={14}
              maxToRenderPerBatch={8}
              updateCellsBatchingPeriod={40}
              windowSize={7}
              ListFooterComponent={lens && !lens.plain && !lensHits && found && found.length < lens.total ? (
                <Pressable accessibilityRole="button" onPress={moreLens} style={[styles.chip, { alignSelf: "center", marginVertical: 12 }]}>
                  <Text style={styles.chipText}>Show more ({(lens.total - found.length).toLocaleString()} left)</Text>
                </Pressable>
              ) : null}
              ListEmptyComponent={error ? null : <Text style={[styles.hint, { marginTop: 24, textAlign: "center" }]}>This folder is empty.</Text>}
              renderItem={({ item: i }) => {
                const k = kindOf(i);
                const on = selected.includes(i.path);
                if (grid) {
                  const cell = Math.floor((width - 36) / 3);
                  return (
                    <Pressable flat accessibilityRole="button" onPress={() => open(i)} onLongPress={() => setSelected(toggleIn(selected, i.path))} style={[styles.cell, { width: cell, height: fileCellHeight(cell, rowK), overflow: "hidden" }, on && styles.rowOn]}>
                      {k === "image" || k === "video" ? (
                        <Thumb item={i} kind={k} fallbackSize={52} style={{ backgroundColor: "#F0EEE9", borderRadius: 12, height: cell - 14, width: cell - 14 }} />
                      ) : (
                        <View style={{ alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 12, height: cell - 14, justifyContent: "center", width: cell - 14 }}>
                          <FileIcon kind={k} size={52} />
                        </View>
                      )}
                      {selected.length ? <MaterialIcons name={on ? "check-circle" : "radio-button-unchecked"} size={20} color={on ? "#A31621" : "#FFFFFF"} style={styles.cellCheck} /> : null}
                      <Text numberOfLines={2} style={styles.cellName}>{i.name}</Text>
                    </Pressable>
                  );
                }
                return (
                  <Pressable
                    flat
                    accessibilityRole="button"
                    onPress={() => open(i)}
                    onLongPress={() => setSelected(toggleIn(selected, i.path))}
                    style={[styles.fileRow, { height: fileRowHeight(rowK), overflow: "hidden" }, on && styles.rowOn]}
                  >
                    {selected.length ? (
                      <MaterialIcons name={on ? "check-circle" : "radio-button-unchecked"} size={24} color={on ? "#A31621" : "#A19D96"} />
                    ) : k === "image" || k === "video" ? (
                      <Thumb item={i} kind={k} fallbackSize={30} style={styles.thumb} />
                    ) : (
                      <FileGlyph item={i} kind={k} />
                    )}
                    <View style={styles.rowText}>
                      <Text numberOfLines={1} style={[styles.fileName, !found && isDotName(i.name) && { opacity: 0.6 }]}>{i.name}</Text>
                      <Text numberOfLines={1} style={styles.hint}>{found ? `${parentOf(i.path) || "Phone"} · ` : isDotName(i.name) ? "Hidden · " : ""}{rowDate(i)}</Text>
                    </View>
                    <Text numberOfLines={1} style={styles.rowEnd}>{i.dir ? `${i.count ?? 0} item${i.count === 1 ? "" : "s"}` : formatBytes(i.size)}</Text>
                  </Pressable>
                );
              }}
            />
            )}
          </>
        )}

        {note ? (
          <Pressable onPress={() => setNote("")} style={styles.note}>
            <Text style={styles.noteText}>{note}</Text>
          </Pressable>
        ) : null}
        {job ? (
          <JobBar
            status={job.status}
            cancelling={job.cancelling}
            onCancel={() => {
              job.handle.cancel();
              setJob((j) => (j ? { ...j, cancelling: true } : j));
            }}
          />
        ) : null}
        {(busy && !job) || (loading && items.length === 0) ? <Text style={[styles.hint, { textAlign: "center" }]}>{loading ? "Opening…" : "Working…"}</Text> : null}
        {undo && !job ? (
          <UndoBar
            text={undo.text}
            onClose={() => setUndo(null)}
            onUndo={() => {
              const id = undo.opId;
              setUndo(null);
              void undoOp(id).then(async (r) => {
                setNote(r.text);
                setOps(await loadOps());
                if (page === "apks" || page === "dups" || page === "cleanup") { setDupGroups(null); refreshPage(); if (page === "dups") goDups(); }
                else refreshHere();
              });
            }}
          />
        ) : null}

        {access && page === "files" && clip ? (
          <View style={styles.bar}>
            <Text numberOfLines={1} style={styles.barText}>{clip.kind === "copy" ? "Copy" : "Move"} {clip.paths.length} here?</Text>
            <Pressable accessibilityRole="button" onPress={() => void paste()} style={styles.primarySmall}>
              <Text style={styles.primaryText}>{clip.kind === "copy" ? "Copy here" : "Move here"}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setClip(null)} style={styles.chip}>
              <Text style={styles.chipText}>Cancel</Text>
            </Pressable>
          </View>
        ) : null}

        {access && page === "files" && sel.length ? (
          <View style={styles.bar}>
            <Text style={styles.barText}>{sel.length}</Text>
            {onSend ? <BarBtn icon="send" label="Send" onPress={() => sendItems(sel)} /> : null}
            <BarBtn icon="select-all" label="All" onPress={() => setSelected(shown.map((s) => s.path))} />
            <BarBtn icon="content-copy" label="Copy" onPress={() => { setClip({ kind: "copy", paths: selected }); setSelected([]); setNote("Open the folder you want, then tap Copy here."); }} />
            <BarBtn icon="drive-file-move" label="Move" onPress={() => { setClip({ kind: "move", paths: selected }); setSelected([]); setNote("Open the folder you want, then tap Move here."); }} />
            <BarBtn icon="folder-zip" label="Zip" onPress={() => zipChoice(selected)} />
            <BarBtn icon="lock" label="Vault" onPress={() => { setVaultPending(selected); setSelected([]); setPage("vault"); }} />
            {single && isArchive(single.name) ? <BarBtn icon="unarchive" label="Unzip" onPress={() => void unzipHere(single.path)} /> : null}
            {sel.length && sel.every((x) => !x.dir && (kindOf(x) === "audio" || kindOf(x) === "video")) ? <BarBtn icon="queue-music" label="Playlist" onPress={() => { pickPlaylist(sel.map((x) => ({ path: x.path, name: x.name }))); setSelected([]); }} /> : null}
            {sel.length && sel.every((x) => !x.dir && (kindOf(x) === "audio" || kindOf(x) === "video")) ? <BarBtn icon="headphones" label="Play as audio" onPress={() => { playQueue(sel.map((x) => ({ path: x.path, name: x.name })), 0); setSelected([]); }} /> : null}
            {single ? <BarBtn icon="drive-file-rename-outline" label="Rename" onPress={() => rename(single)} /> : null}
            {sel.length > 1 && !lens ? <BarBtn icon="drive-file-rename-outline" label="Rename all" onPress={() => setBatch(true)} /> : null}
            {single && !single.dir ? <BarBtn icon="share" label="Share" onPress={() => openItem(single.path, true)} /> : null}
            {single ? <BarBtn icon={isFavorite(favs, single.path) ? "star" : "star-border"} label={isFavorite(favs, single.path) ? "Unpin" : "Pin"} onPress={() => togglePin(single)} /> : null}
            {single ? <BarBtn icon="info-outline" label="Details" onPress={() => details(single)} /> : null}
            <BarBtn icon="delete-outline" label="Delete" onPress={() => remove(selected)} />
          </View>
        ) : null}

        <MusicBar />
        {viewer ? (
          <FileViewer
            items={viewer.items}
            index={viewer.index}
            onClose={() => setViewer(null)}
            onShare={(p) => void openItem(p, true)}
            onSend={onSend ? (p) => sendPaths([p], () => setViewer(null)) : undefined}
            onOpenOther={(p) => void openItem(p, false)}
            onDelete={(p) => remove([p], () => setViewer(null))}
          />
        ) : null}
        {archive ? (
          <ArchiveSheet
            path={archive.path}
            name={archive.name}
            password={archive.password}
            onNeedPassword={(wrong) => setPwAsk({ kind: "look", paths: [archive.path], error: wrong ? "That password did not work." : undefined })}
            onExtract={(names) => void extractFrom(archive, names)}
            onClose={() => setArchive(null)}
          />
        ) : null}
        {pwAsk ? (
          <PasswordPrompt
            title={pwAsk.kind !== "zip" ? "This archive needs a password" : "Choose a password for the zip"}
            hint={pwAsk.kind === "zip" ? "Anyone opening the zip needs it. It cannot be recovered if forgotten." : undefined}
            button={pwAsk.kind !== "zip" ? "Open" : "Make zip"}
            error={pwAsk.error}
            onCancel={() => setPwAsk(null)}
            onSubmit={(pw) => {
              const a = pwAsk;
              setPwAsk(null);
              if (a.kind === "unpack") void unzipHere(a.paths[0], pw);
              else if (a.kind === "look") setArchive((cur) => (cur ? { ...cur, password: pw } : cur));
              else void zipProtected(a.paths, pw);
            }}
          />
        ) : null}
        {usearch ? <UniversalSearch filesOnly folder={page === "files" ? path : ""} onClose={() => setUsearch(false)} onSend={onSend ? (h) => { setUsearch(false); sendItems([{ path: h.path, name: h.name, dir: false, size: h.size, modified: h.modified }]); } : undefined} /> : null}
        <FoldersSheet visible={foldersOpen} onClose={() => { setFoldersOpen(false); if (lens && lens.kind === "audio") openLens({ ...lens }, true); }} />
        {docView ? <DocViewer path={docView.path} name={docView.name} onClose={() => setDocView(null)} onSend={onSend ? () => sendPaths([docView.path], () => setDocView(null)) : undefined} onShare={() => void openItem(docView.path, true)} onOther={() => void openItem(docView.path, false)} onDelete={() => remove([docView.path], () => setDocView(null))} /> : null}
        {drawer ? (
          <Sheet visible title="Pinned and recent" onClose={() => setDrawer(false)}>
            <SheetGroup>
              {favs.length ? favs.map((f) => <SheetRow key={`p${f.path}`} icon={f.dir === false ? "push-pin" : "folder"} label={f.label} hint={parentOf(f.path) || "Phone"} onPress={() => openPinned(f)} />) : <SheetRow icon="push-pin" label="Nothing pinned yet" hint="Select a file or folder, then tap Pin" />}
            </SheetGroup>
            {recents.length ? (
              <SheetGroup>
                {recents.map((f) => <SheetRow key={`r${f.path}`} icon="history" label={f.label} hint={parentOf(f.path) || "Phone"} onPress={() => openPinned({ ...f, dir: true })} />)}
              </SheetGroup>
            ) : null}
          </Sheet>
        ) : null}
        {more ? (
          <MoreMenu
            onClose={() => setMore(false)}
            items={[
              ...(page === "files" && !lens ? [{ icon: isFavorite(favs, path) ? "star" : "star-border", label: isFavorite(favs, path) ? "Remove this folder from favorites" : "Add this folder to favorites", onPress: toggleFav }] : []),
              { icon: "create-new-folder", label: "New folder", onPress: newFolder },
              { icon: "note-add", label: "New text file", onPress: newTextFile },
              { icon: "data-usage", label: "Show folder sizes", onPress: () => void calcSizes() },
              { icon: grid ? "view-list" : "grid-view", label: grid ? "Show as a list" : "Show as a grid", onPress: () => { setGrid(!grid); void saveGrid(!grid); } },
              {
                icon: "dark-mode",
                label: "Look and text size",
                onPress: () =>
                  appAlert("Look and text size", `Look: ${appearanceLabel(getAppearance())}. Text: ${textSizeLabel(getTextSize())}.`, [
                    { text: "Light", onPress: () => setAppearance("light") },
                    { text: "Dark", onPress: () => setAppearance("dark") },
                    { text: "Follow the phone", onPress: () => setAppearance("auto") },
                    { text: `Text: ${textSizeLabel(nextTextSize(getTextSize()))}`, onPress: () => setTextSize(nextTextSize(getTextSize())) },
                  ]),
              },
              { icon: hidden ? "visibility-off" : "visibility", label: hidden ? "Hide hidden files" : "Show hidden files", onPress: () => setHidden(!hidden) },
              { icon: "wifi", label: "Share files over Wi-Fi", onPress: () => setWifi(true) },
              { icon: "delete-outline", label: "Recycle folder", onPress: showRecycle },
              { icon: "history", label: "Recent actions", onPress: () => void showHistory() },
            ]}
          />
        ) : null}
        {wifi ? <WifiSharePanel onClose={() => setWifi(false)} onNeedAccess={() => { setWifi(false); openAccessSettings(); }} /> : null}
        {detailsPath ? <DetailsSheet path={detailsPath} onClose={() => setDetailsPath(null)} onSend={onSend ? () => { const p = detailsPath; setDetailsPath(null); const known = byPath(p); sendItems([known ?? { path: p, name: p.slice(p.lastIndexOf("/") + 1), dir: false, size: 0 }]); } : undefined} /> : null}
        {batch ? <BatchRename items={sel.map((x) => ({ path: x.path, name: x.name, modified: x.modified }))} folderNames={items.map((x) => x.name)} onApply={(o) => void applyBatch(o)} onClose={() => setBatch(false)} /> : null}
        {editor ? (
          <TextEditor
            name={editor.name}
            initial={editor.text}
            onSave={(t) => {
              const r = saveText(editor.path, t);
              if (r.ok) setEditor({ ...editor, text: t });
              return r.ok ? null : r.error ?? "It could not be saved.";
            }}
            onClose={() => {
              setEditor(null);
              refreshHere();
            }}
          />
        ) : null}

        {prompt ? (
          <Sheet visible title={prompt.title} onClose={() => setPrompt(null)}>
            <View>
              <TextInput autoFocus value={promptText} onChangeText={setPromptText} style={styles.promptInput} selectTextOnFocus />
              <View style={{ flexDirection: "row", gap: 12, justifyContent: "flex-end", marginTop: 12 }}>
                <Pressable accessibilityRole="button" onPress={() => setPrompt(null)} style={styles.chip}>
                  <Text style={styles.chipText}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const run = prompt.run;
                    const v = promptText;
                    setPrompt(null);
                    run(v);
                  }}
                  style={styles.primarySmall}
                >
                  <Text style={styles.primaryText}>{prompt.ok}</Text>
                </Pressable>
              </View>
            </View>
          </Sheet>
        ) : null}
      </View>
    </View>
  );
}

const BADGES: Record<string, string> = { dcim: "photo-camera", documents: "insert-drive-file", download: "file-download", downloads: "file-download", movies: "play-arrow", music: "music-note", pictures: "image", recordings: "mic", podcasts: "podcasts" };

/** The folder or file picture in a row: Samsung-style blue folders, with a small badge for the well-known ones. */
function FileGlyph({ item, kind }: { item: FileItem; kind: Kind }) {
  if (item.dir) {
    const badge = BADGES[item.name.toLowerCase()];
    return (
      <View style={styles.glyph}>
        <FileIcon kind="folder" size={44} />
        {badge ? (
          <View style={styles.badge}>
            <MaterialIcons name={badge as IconName} size={11} color="#FFFFFF" />
          </View>
        ) : null}
      </View>
    );
  }
  if (kind === "apk") return <ApkGlyph path={item.path} />;
  return (
    <View style={styles.glyph}>
      <FileIcon kind={kind} size={38} />
    </View>
  );
}

/** A picture for a photo or video: from the app's thumbnail cache, with the plain icon until it loads or if there is none. */
const sameStyle = (a: object, b: object): boolean => {
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  const kx = Object.keys(x);
  return kx.length === Object.keys(y).length && kx.every((k) => x[k] === y[k]);
};
/** A picture or video thumbnail. Drawn once per file (not again when you select something), made in a short line, and dropped if you scroll past. */
const Thumb = memo(function Thumb({ item, kind, style, fallbackSize, px }: { item: FileItem; kind: Kind; style: object; fallbackSize: number; px?: number }) {
  const [uri, setUri] = useState<string | null>(() => thumbCached(item.path, item.modified, px) ?? null);
  useEffect(() => {
    const have = thumbCached(item.path, item.modified, px);
    if (have !== undefined) { setUri(have); return; }
    setUri(null);
    const req = thumbRequest(item.path, item.modified, px);
    let live = true;
    void req.promise.then((u) => live && setUri(u)).catch(() => undefined);
    return () => {
      live = false;
      req.cancel();
    };
  }, [item.path, item.modified, px]);
  if (uri) return <ExpoImage source={{ uri }} style={style as never} contentFit="cover" transition={90} cachePolicy="memory-disk" recyclingKey={uri} />;
  return (
    <View style={[style, { alignItems: "center", justifyContent: "center" }]}>
      <FileIcon kind={kind} size={fallbackSize} />
    </View>
  );
}, (a, b) => a.item.path === b.item.path && a.item.modified === b.item.modified && a.kind === b.kind && a.px === b.px && a.fallbackSize === b.fallbackSize && sameStyle(a.style, b.style));

/** The real icon of the app inside an .apk, with the plain Android icon until it loads or if there is none. */
function ApkGlyph({ path }: { path: string }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void apkIconUri(path).then((u) => live && setUri(u)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [path]);
  return (
    <View style={styles.glyph}>
      {uri ? <Image source={{ uri }} style={{ borderRadius: 12, height: 40, width: 40 }} /> : <MaterialIcons name="android" size={32} color={LOOK.good} />}
    </View>
  );
}

const rowDate = (i: FileItem): string => (i.modified ? new Date(i.modified).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");

function ToolBtn({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.toolBtn}>
      <MaterialIcons name={icon} size={22} color="#1F1D1B" />
    </Pressable>
  );
}
function BarBtn({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.barBtn}>
      <MaterialIcons name={icon} size={22} color="#1F1D1B" />
      <Text style={styles.barLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles(StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  panel: { backgroundColor: LOOK.bg, bottom: 0, left: 0, paddingBottom: 8, paddingHorizontal: 16, paddingTop: (StatusBar.currentHeight ?? 24) + 6, position: "absolute", right: 0, top: 0 },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 6, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  eyebrow: { color: "#77736D", fontSize: 11, fontWeight: "600", letterSpacing: 1 },
  title: { color: LOOK.ink, fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  value: { color: "#1F1D1B", fontSize: 15 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  card: { backgroundColor: "#F9F8F5", borderRadius: 16, gap: 8, marginTop: 8, padding: 14 },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, marginTop: 6, paddingVertical: 12 },
  primarySmall: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  secondary: { alignItems: "center", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, paddingVertical: 12 },
  secondaryText: { color: "#1F1D1B", fontSize: 14, fontWeight: "600" },
  tools: { alignItems: "center", flexDirection: "row", gap: 4 },
  search: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, flex: 1, flexDirection: "row", gap: 8, paddingHorizontal: 12 },
  searchInput: { color: "#1F1D1B", flex: 1, fontSize: 13, paddingVertical: 8 },
  toolBtn: { alignItems: "center", height: 40, justifyContent: "center", width: 36 },
  crumbs: { flexGrow: 0, marginTop: 6, maxHeight: 34 },
  crumb: { color: "#77736D", fontSize: 13, paddingVertical: 6 },
  crumbHere: { color: "#1F1D1B", fontWeight: "700" },
  sortRow: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 4, marginTop: 4 },
  chip: { backgroundColor: "#F9F8F5", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipOn: { backgroundColor: "#A31621" },
  chipText: { color: "#1F1D1B", fontSize: 12, fontWeight: "600" },
  chipTextOn: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  row: { alignItems: "center", borderRadius: 12, flexDirection: "row", gap: 12, minHeight: 56, paddingHorizontal: 6, paddingVertical: 6 },
  rowOn: { backgroundColor: "#F9F8F5" },
  rowText: { flex: 1 },
  fileRow: { alignItems: "center", borderBottomColor: LOOK.line, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: 12, minHeight: 68, paddingHorizontal: 4, paddingVertical: 8 },
  fileName: { color: LOOK.ink, fontSize: 17 },
  rowEnd: { color: LOOK.quiet, fontSize: 14, fontWeight: "700", maxWidth: 110 },
  pill: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flexDirection: "row", gap: 8, marginTop: 4, minHeight: 46, paddingHorizontal: 16 },
  pillCount: { color: LOOK.soft, fontSize: 14, fontWeight: "600" },
  iconChip: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 36, justifyContent: "center", width: 36 },
  countRow: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 4 },
  viewBtn: { alignItems: "center", flexDirection: "row", gap: 4, minHeight: 40, paddingHorizontal: 4 },
  viewText: { color: LOOK.ink, fontSize: 18, fontWeight: "700" },
  sortText: { color: LOOK.soft, fontSize: 16 },
  sortDivider: { backgroundColor: LOOK.line, height: 18, marginHorizontal: 4, width: 1 },
  glyph: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  badge: { alignItems: "center", backgroundColor: LOOK.folderDark, borderColor: LOOK.bg, borderRadius: 999, borderWidth: 1.5, bottom: 2, height: 18, justifyContent: "center", position: "absolute", right: 0, width: 18 },
  cell: { alignItems: "center", borderRadius: 12, padding: 8 },
  cellCheck: { position: "absolute", right: 12, top: 12 },
  cellName: { color: "#1F1D1B", fontSize: 12, marginTop: 4, textAlign: "center" },
  thumb: { backgroundColor: "#F0EEE9", borderRadius: 8, height: 28, width: 28 },
  note: { backgroundColor: "#1F1D1B", borderRadius: 16, marginTop: 6, padding: 10 },
  noteText: { color: "#FFFFFF", fontSize: 13 },
  bar: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 16, flexDirection: "row", flexWrap: "wrap", gap: 2, marginTop: 8, paddingHorizontal: 8, paddingVertical: 6 },
  barText: { color: "#1F1D1B", flexGrow: 1, fontSize: 14, fontWeight: "700", paddingHorizontal: 6 },
  barBtn: { alignItems: "center", minWidth: 44, paddingHorizontal: 2 },
  barLabel: { color: "#1F1D1B", fontSize: 10 },
  promptWrap: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "center", padding: 24 },
  promptCard: { backgroundColor: "#FFFFFF", borderRadius: 16, elevation: 6, padding: 18 },
  promptInput: { borderBottomColor: "#A31621", borderBottomWidth: 2, color: "#1F1D1B", fontSize: 16, marginTop: 10, paddingVertical: 6 },
}));
