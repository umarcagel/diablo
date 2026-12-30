import { NAV_PAD } from "@/constants/nav";
import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Image, Modal, PixelRatio, Pressable, ScrollView, StatusBar, StyleSheet, Text, useWindowDimensions, View, type ViewToken } from "react-native";

import { pdfInfo, pdfPage, readDocument, type DocData } from "@/lib/files-api";
import { kv } from "@/lib/storage";
import { findDocumentTasks, readDocumentAloud, saveDocumentAsNote } from "@/lib/doc-actions";
import { controlReader, readerStatus } from "@/lib/reader";
import { rememberPosition, savedPosition, useResume } from "@/lib/position";
import { ResumePill } from "@/components/resume-pill";
import { colLetter, docKind, FONT_STEPS, pageHeight, PDF_ZOOMS, step, widest } from "@/shared/docs";

type Props = { path: string; name: string; onClose: () => void; onShare?: () => void; onSend?: () => void; onOther?: () => void; onDelete?: () => void };

function PdfPageView({ path, index, width, height }: { path: string; index: number; width: number; height: number }) {
  const [uri, setUri] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let live = true;
    setUri(null);
    void pdfPage(path, index, Math.round(width * PixelRatio.get())).then((p) => {
      if (!live) return;
      if (p) setUri("file://" + p);
      else setBad(true);
    });
    return () => {
      live = false;
    };
  }, [path, index, width]);
  return (
    <View style={[styles.page, { height, width }]}>
      {uri ? <Image source={{ uri }} style={{ height, width }} resizeMode="contain" /> : <Text style={styles.msg}>{bad ? "This page could not be drawn." : "Drawing page " + (index + 1) + "…"}</Text>}
    </View>
  );
}

function PdfView({ path, height }: { path: string; height: number }) {
  const listRef = useRef<FlatList<number>>(null);
  const [start, setStart] = useState<number | null>(null);
  const [resumed, setResumed] = useState(false);
  useEffect(() => {
    let live = true;
    void savedPosition(`pdf:${path}`).then((p) => {
      if (!live) return;
      setStart(p);
      if (p > 1) {
        setResumed(true);
        setTimeout(() => live && setResumed(false), 6000);
      }
    });
    return () => {
      live = false;
    };
  }, [path]);
  const { width: sw } = useWindowDimensions();
  const [info, setInfo] = useState<{ pages: number; sizes: [number, number][] } | null>(null);
  const [err, setErr] = useState("");
  const [zoom, setZoom] = useState<number>(1);
  const [at, setAt] = useState(1);
  useEffect(() => {
    void pdfInfo(path).then((r) => (r.ok && r.pages ? setInfo({ pages: r.pages, sizes: r.sizes ?? [] }) : setErr(r.error ?? "This PDF has no pages.")));
  }, [path]);
  const onView = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const first = viewableItems.find((v) => v.index != null);
    if (first?.index != null) {
      setAt(first.index + 1);
      rememberPosition(`pdf:${path}`, first.index + 1);
    }
  }).current;
  const w = sw * zoom;
  const offsets = useMemo(() => {
    const out: number[] = [];
    let y = 0;
    for (let i = 0; i < (info?.pages ?? 0); i++) {
      out.push(y);
      y += pageHeight(info!.sizes[i], w) + 8;
    }
    return out;
  }, [info, w]);
  if (err) return <Text style={styles.msg}>{err}</Text>;
  if (!info || start == null) return <Text style={styles.msg}>Opening…</Text>;
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.zoomBar}>
        <Text style={styles.count}>Page {at} of {info.pages}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" onPress={() => setZoom(step(PDF_ZOOMS, zoom as 1, -1))} style={styles.zbtn}>
          <MaterialIcons name="remove" size={22} color="#FFFFFF" />
        </Pressable>
        <Text style={styles.count}>{Math.round(zoom * 100)}%</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={() => setZoom(step(PDF_ZOOMS, zoom as 1, 1))} style={styles.zbtn}>
          <MaterialIcons name="add" size={22} color="#FFFFFF" />
        </Pressable>
      </View>
      <ScrollView horizontal nestedScrollEnabled style={{ flex: 1 }} contentContainerStyle={{ width: w }}>
        <FlatList
          ref={listRef}
          getItemLayout={(_d, i) => ({ index: i, length: pageHeight(info.sizes[i], w), offset: offsets[i] ?? 0 })}
          initialScrollIndex={Math.min(Math.max(0, start - 1), info.pages - 1)}
          data={Array.from({ length: info.pages }, (_, i) => i)}
          keyExtractor={(i) => String(i)}
          style={{ height: height - 52, width: w }}
          initialNumToRender={2}
          windowSize={5}
          maxToRenderPerBatch={2}
          removeClippedSubviews
          onViewableItemsChanged={onView}
          viewabilityConfig={{ itemVisiblePercentThreshold: 40 }}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          renderItem={({ item }) => <PdfPageView path={path} index={item} width={w} height={pageHeight(info.sizes[item], w)} />}
        />
      </ScrollView>
      <ResumePill show={resumed} bottom={NAV_PAD + 24} onStartOver={() => (listRef.current?.scrollToIndex({ index: 0, animated: false }), setResumed(false), rememberPosition(`pdf:${path}`, 1))} />
    </View>
  );
}

function DocxView({ doc, size, k }: { doc: Extract<DocData, { kind: "docx" }>; size: number; k: string }) {
  const ref = useRef<ScrollView>(null);
  const r = useResume(`doc:${k}`, (y) => ref.current?.scrollTo({ y, animated: false }));
  return (
    <View style={{ flex: 1 }}>
    <ScrollView ref={ref} onScroll={r.onScroll} scrollEventThrottle={r.scrollEventThrottle} onContentSizeChange={r.onContentSizeChange} contentContainerStyle={{ padding: 18, paddingBottom: 90 + NAV_PAD }}>
      {doc.blocks.map((b, i) => {
        if (b.t === "tbl") {
          const rows = b.rows ?? [];
          const cols = widest(rows);
          return (
            <ScrollView key={i} horizontal style={{ marginVertical: 10 }}>
              <View style={styles.table}>
                {rows.map((r, ri) => (
                  <View key={ri} style={{ flexDirection: "row" }}>
                    {Array.from({ length: cols }, (_, ci) => (
                      <Text key={ci} selectable style={[styles.cell, { fontSize: size - 2, width: 140 }]}>{r[ci] ?? ""}</Text>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          );
        }
        if (b.t === "h") return <Text key={i} selectable style={[styles.head, { fontSize: size + Math.max(0, 8 - 2 * (b.l ?? 1)) }]}>{b.x}</Text>;
        if (b.t === "li") return <Text key={i} selectable style={[styles.body, { fontSize: size, paddingLeft: 14 }]}>•  {b.x}</Text>;
        return <Text key={i} selectable style={[styles.body, { fontSize: size }]}>{b.x}</Text>;
      })}
      {doc.truncated ? <Text style={styles.msg}>This document is very long, so only the first part is shown. Use “Other app” for the rest.</Text> : null}
      {doc.pictures > 0 ? <Text style={styles.note}>This document has {doc.pictures} picture{doc.pictures === 1 ? "" : "s"} and a layout that Diablo does not draw. Use “Other app” to see it exactly.</Text> : null}
    </ScrollView>
    <ResumePill show={r.resumed} bottom={NAV_PAD + 24} onStartOver={r.startOver} />
    </View>
  );
}

function XlsxView({ doc, size, k }: { doc: Extract<DocData, { kind: "xlsx" }>; size: number; k: string }) {
  const [tab, setTab] = useState(0);
  const ref = useRef<ScrollView>(null);
  const r = useResume(`doc:${k}:${tab}`, (y) => ref.current?.scrollTo({ y, animated: false }));
  const sheet = doc.sheets[Math.min(tab, doc.sheets.length - 1)];
  if (!sheet) return <Text style={styles.msg}>This workbook is empty.</Text>;
  const cols = widest(sheet.rows);
  return (
    <View style={{ flex: 1 }}>
      <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, padding: 10 }}>
        {doc.sheets.map((s, i) => (
          <Pressable key={s.name + i} accessibilityRole="button" onPress={() => setTab(i)} style={[styles.tab, i === tab && styles.tabOn]}>
            <Text style={i === tab ? styles.tabTextOn : styles.tabText}>{s.name}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView horizontal>
        <ScrollView ref={ref} onScroll={r.onScroll} scrollEventThrottle={r.scrollEventThrottle} onContentSizeChange={r.onContentSizeChange} contentContainerStyle={{ paddingBottom: 90 + NAV_PAD }}>
          <View style={{ flexDirection: "row" }}>
            <Text style={[styles.cellHead, { width: 40 }]} />
            {Array.from({ length: cols }, (_, c) => (
              <Text key={c} style={[styles.cellHead, { width: 120 }]}>{colLetter(c)}</Text>
            ))}
          </View>
          {sheet.rows.map((r, ri) => (
            <View key={ri} style={{ flexDirection: "row" }}>
              <Text style={[styles.cellHead, { width: 40 }]}>{ri + 1}</Text>
              {Array.from({ length: cols }, (_, c) => (
                <Text key={c} numberOfLines={3} style={[styles.cell, { fontSize: size - 2, width: 120 }]}>{r[c] ?? ""}</Text>
              ))}
            </View>
          ))}
          {sheet.totalRows > sheet.rows.length ? <Text style={styles.note}>Showing the first {sheet.rows.length} of {sheet.totalRows} rows.</Text> : null}
          <Text style={styles.note}>Numbers show as stored: dates appear as serial numbers and formulas show their last saved result.</Text>
        </ScrollView>
      </ScrollView>
      <ResumePill show={r.resumed} bottom={NAV_PAD + 24} onStartOver={r.startOver} />
    </View>
  );
}

function PptxView({ doc, size, k }: { doc: Extract<DocData, { kind: "pptx" }>; size: number; k: string }) {
  const ref = useRef<ScrollView>(null);
  const r = useResume(`doc:${k}`, (y) => ref.current?.scrollTo({ y, animated: false }));
  return (
    <View style={{ flex: 1 }}>
    <ScrollView ref={ref} onScroll={r.onScroll} scrollEventThrottle={r.scrollEventThrottle} onContentSizeChange={r.onContentSizeChange} contentContainerStyle={{ padding: 14, paddingBottom: 90 + NAV_PAD, gap: 12 }}>
      {doc.slides.map((s) => (
        <View key={s.n} style={styles.slide}>
          <Text style={styles.slideNo}>Slide {s.n}</Text>
          {s.lines.length ? (
            s.lines.map((l, i) => (
              <Text key={i} selectable style={[i === 0 ? styles.head : styles.body, { fontSize: i === 0 ? size + 3 : size }]}>{l}</Text>
            ))
          ) : (
            <Text style={styles.note}>No text on this slide.</Text>
          )}
        </View>
      ))}
      <Text style={styles.note}>Pictures, shapes and animations are not drawn. Use “Other app” to see the slides exactly.</Text>
    </ScrollView>
    <ResumePill show={r.resumed} bottom={NAV_PAD + 24} onStartOver={r.startOver} />
    </View>
  );
}

/** Reads PDF, Word, Excel and PowerPoint files inside Diablo. A simplified view, not an exact copy of the layout. */
export function DocViewer({ path, name, onClose, onShare, onSend, onOther, onDelete }: Props) {
  const { height } = useWindowDimensions();
  const kind = docKind(name);
  const [doc, setDoc] = useState<DocData | null>(null);
  const [err, setErr] = useState("");
  const [size, setSize] = useState<number>(15);
  const [msg, setMsg] = useState("");
  const [working, setWorking] = useState(false);
  const run = (job: () => Promise<{ ok: boolean; error?: string; message?: string }>) => {
    if (working) return;
    setWorking(true);
    setMsg("");
    void job()
      .then((r) => setMsg(r.ok ? (r.message ?? "Done.") : (r.error ?? "That did not work.")))
      .catch(() => setMsg("That did not work."))
      .finally(() => setWorking(false));
  };
  const toggleRead = () => {
    if (readerStatus().state === "playing") {
      controlReader("stop");
      setMsg("Stopped reading.");
      return;
    }
    run(() => readDocumentAloud(path, name));
  };
  useEffect(() => {
    if (!kind || kind === "pdf") return;
    void readDocument(path).then((r) => (r.ok && r.doc ? setDoc(r.doc) : setErr(r.error ?? "It could not be read.")));
  }, [path, kind]);
  return (
    <Modal animationType="slide" statusBarTranslucent onRequestClose={onClose}>
    <View style={styles.wrap}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.round}>
          <MaterialIcons name="arrow-back" size={22} color="#FFFFFF" />
        </Pressable>
        <Text numberOfLines={1} style={styles.title}>{name}</Text>
        {onDelete ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Delete" onPress={onDelete} style={styles.round}>
            <MaterialIcons name="delete-outline" size={22} color="#FFFFFF" />
          </Pressable>
        ) : null}
        {kind && kind !== "pdf" ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="Smaller text" onPress={() => setSize(step(FONT_STEPS, size as 15, -1))} style={styles.zbtn}>
              <Text style={styles.az}>A−</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Bigger text" onPress={() => setSize(step(FONT_STEPS, size as 15, 1))} style={styles.zbtn}>
              <Text style={styles.az}>A+</Text>
            </Pressable>
          </>
        ) : null}
      </View>
      <View style={styles.body2}>
        {kind === "pdf" ? (
          <PdfView path={path} height={height - 190} />
        ) : err ? (
          <Text style={styles.msg}>{err}</Text>
        ) : !doc ? (
          <Text style={styles.msg}>Opening…</Text>
        ) : doc.kind === "docx" ? (
          <View style={styles.paper}><DocxView doc={doc} size={size} k={path} /></View>
        ) : doc.kind === "xlsx" ? (
          <View style={styles.paper}><XlsxView doc={doc} size={size} k={path} /></View>
        ) : (
          <PptxView doc={doc} size={size} k={path} />
        )}
      </View>
      {msg ? <Text style={styles.toast}>{msg}</Text> : null}
      <View style={styles.bottom}>
        <Pressable accessibilityRole="button" onPress={toggleRead} style={styles.act}>
          <MaterialIcons name="volume-up" size={22} color="#FFFFFF" />
          <Text numberOfLines={1} style={styles.actText}>Read aloud</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => run(() => saveDocumentAsNote(kv, path, name))} style={styles.act}>
          <MaterialIcons name="note-add" size={22} color="#FFFFFF" />
          <Text numberOfLines={1} style={styles.actText}>Save as note</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => run(() => findDocumentTasks(kv, path, name))} style={styles.act}>
          <MaterialIcons name="checklist" size={22} color="#FFFFFF" />
          <Text numberOfLines={1} style={styles.actText}>Find tasks</Text>
        </Pressable>
        {onSend ? (
          <Pressable accessibilityRole="button" onPress={onSend} style={styles.act}>
            <MaterialIcons name="send" size={22} color="#FFFFFF" />
            <Text numberOfLines={1} style={styles.actText}>Send</Text>
          </Pressable>
        ) : null}
        {onShare ? (
          <Pressable accessibilityRole="button" onPress={onShare} style={styles.act}>
            <MaterialIcons name="share" size={22} color="#FFFFFF" />
            <Text numberOfLines={1} style={styles.actText}>Share</Text>
          </Pressable>
        ) : null}
        {onOther ? (
          <Pressable accessibilityRole="button" onPress={onOther} style={styles.act}>
            <MaterialIcons name="open-in-new" size={22} color="#FFFFFF" />
            <Text numberOfLines={1} style={styles.actText}>Other app</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: "#1F1D1B", flex: 1, overflow: "hidden", paddingTop: StatusBar.currentHeight ?? 24 },
  top: { alignItems: "center", flexDirection: "row", gap: 8, padding: 14 },
  round: { alignItems: "center", backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  title: { color: "#FFFFFF", flex: 1, fontSize: 15, fontWeight: "600" },
  zbtn: { alignItems: "center", backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 999, height: 38, justifyContent: "center", minWidth: 38, paddingHorizontal: 6 },
  az: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  zoomBar: { alignItems: "center", flexDirection: "row", gap: 12, height: 52, justifyContent: "flex-end", paddingHorizontal: 14 },
  count: { color: "#E7E4DE", fontSize: 12 },
  body2: { flex: 1 },
  paper: { backgroundColor: "#FFFFFF", borderRadius: 16, flex: 1, marginHorizontal: 10, overflow: "hidden" },
  page: { alignItems: "center", backgroundColor: "#FFFFFF", justifyContent: "center", overflow: "hidden" },
  msg: { color: "#A19D96", fontSize: 14, padding: 24, textAlign: "center" },
  note: { color: "#77736D", fontSize: 12, lineHeight: 18, padding: 12 },
  head: { color: "#1F1D1B", fontFamily: "serif", fontWeight: "700", marginBottom: 6, marginTop: 12 },
  body: { color: "#1F1D1B", lineHeight: 24, marginBottom: 8 },
  table: { borderColor: "#E7E4DE", borderWidth: 1 },
  cell: { borderColor: "#E7E4DE", borderWidth: StyleSheet.hairlineWidth, color: "#1F1D1B", padding: 6 },
  cellHead: { backgroundColor: "#F0EEE9", borderColor: "#E7E4DE", borderWidth: StyleSheet.hairlineWidth, color: "#77736D", fontSize: 11, padding: 6, textAlign: "center" },
  tab: { backgroundColor: "#F0EEE9", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  tabOn: { backgroundColor: "#A31621" },
  tabText: { color: "#1F1D1B", fontSize: 13 },
  tabTextOn: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  slide: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 16 },
  slideNo: { color: "#A31621", fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 6 },
  bottom: { backgroundColor: "rgba(0,0,0,0.3)", flexDirection: "row", justifyContent: "space-around", paddingBottom: 14 + NAV_PAD, paddingTop: 10 },
  act: { alignItems: "center", flex: 1, gap: 2, paddingHorizontal: 2 },
  toast: { backgroundColor: "rgba(0,0,0,0.45)", color: "#FFFFFF", fontSize: 13, paddingHorizontal: 14, paddingVertical: 8, textAlign: "center" },
  actText: { color: "#FFFFFF", fontSize: 11 },
});
