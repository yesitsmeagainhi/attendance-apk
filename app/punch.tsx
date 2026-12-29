// import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
// import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";
// import { SafeAreaView } from "react-native-safe-area-context";
// import {
//   Camera,
//   useCameraDevice,
//   useCameraPermission,
//   usePhotoOutput,
// } from "react-native-vision-camera";
// import { createFaceDetectorOutput } from "react-native-vision-camera-face-detector";
// import { Ionicons } from "@expo/vector-icons";
// import { useLocalSearchParams, useRouter } from "expo-router";
// import { api, ApiError } from "../src/api/client";
// import { acquireLocation, compressPhoto, PunchPrepError } from "../src/lib/punch";
// import { Button, Notice } from "../src/components/ui";
// import { colors, radius, spacing, type } from "../src/theme";

// type LocState =
//   | { kind: "pending" }
//   | { kind: "ready"; latitude: number; longitude: number }
//   | { kind: "failed"; message: string };

// type Phase = "capture" | "review" | "done";

// /**
//  * Punch capture, in two steps: frame and shoot, then confirm before it is
//  * recorded. A punch is not editable afterwards, so the review step exists to
//  * stop a bad frame becoming a permanent attendance record.
//  *
//  * GPS acquisition starts on mount, in parallel with the camera warming up,
//  * because the server rejects any punch without coordinates and a cold fix can
//  * take 10-20s.
//  *
//  * Face detection is handled by useFaceDetectorOutput which runs on every
//  * camera frame and calls onFacesDetected on the JS thread — no manual worklet
//  * bridge required. The guide oval turns green when a face is in frame.
//  */
// export default function PunchScreen() {
//   const router = useRouter();
//   const { type } = useLocalSearchParams<{ type: "IN" | "OUT" }>();
//   const punchType: "IN" | "OUT" = type === "OUT" ? "OUT" : "IN";
//   const actionLabel = punchType === "IN" ? "punch in" : "punch out";

//   const { hasPermission, requestPermission } = useCameraPermission();
//   const device = useCameraDevice("front");

//   const [loc, setLoc] = useState<LocState>({ kind: "pending" });
//   const [phase, setPhase] = useState<Phase>("capture");
//   const [photoUri, setPhotoUri] = useState<string | null>(null);
//   const [busy, setBusy] = useState(false);
//   const [error, setError] = useState<string | null>(null);
//   const [geoAlert, setGeoAlert] = useState<ApiError["geoAlert"]>(null);
//   const [faceDetected, setFaceDetected] = useState(false);
//   const [cameraReady, setCameraReady] = useState(false);
//   // Ref version of faceDetected to skip no-op state updates (stable, no deps).
//   const faceDetectedRef = useRef(false);
//   // Set to true during capture so no re-renders occur that could change the
//   // outputs array and trigger a camera session reconfigure → "Camera is closed".
//   const capturingRef = useRef(false);

//   // Photo output — stable across renders (usePhotoOutput uses useMemo internally).
//   const photoOutput = usePhotoOutput();

//   // Face detection output created ONCE via useMemo([]) — bypasses the
//   // useFaceDetectorOutput bug where its internal useMemo depends on `...options`
//   // (always a new {} object), recreating the native output every render and
//   // forcing camera session reconfiguration on every render.
//   // All captured refs (capturingRef, faceDetectedRef, setFaceDetected) are stable.
//   const faceOutput = useMemo(
//     () =>
//       createFaceDetectorOutput({
//         onFacesDetected: (faces) => {
//           if (capturingRef.current) return;
//           const detected = faces.length > 0;
//           if (faceDetectedRef.current !== detected) {
//             faceDetectedRef.current = detected;
//             setFaceDetected(detected);
//           }
//         },
//         onError: (_e) => {},
//       }),
//     [],
//   );

//   // Stable outputs array — both objects are stable so this never changes.
//   const outputs = useMemo(() => [photoOutput, faceOutput], [photoOutput, faceOutput]);

//   const refreshLocation = useCallback(async () => {
//     setLoc({ kind: "pending" });
//     setError(null);
//     try {
//       const fix = await acquireLocation();
//       setLoc({ kind: "ready", ...fix });
//     } catch (e) {
//       setLoc({
//         kind: "failed",
//         message: e instanceof PunchPrepError ? e.message : "Couldn't determine your location.",
//       });
//     }
//   }, []);

//   useEffect(() => {
//     let cancelled = false;
//     (async () => {
//       try {
//         const fix = await acquireLocation();
//         if (!cancelled) setLoc({ kind: "ready", ...fix });
//       } catch (e) {
//         if (!cancelled) {
//           setLoc({
//             kind: "failed",
//             message: e instanceof PunchPrepError ? e.message : "Couldn't determine your location.",
//           });
//         }
//       }
//     })();
//     return () => {
//       cancelled = true;
//     };
//   }, []);

//   async function onCapture() {
//     if (busy || !cameraReady) return;
//     setError(null);
//     setBusy(true);
//     capturingRef.current = true; // block face-detector state updates during capture
//     try {
//       // capturePhotoToFile writes directly to a temp file; filePath is a bare
//       // filesystem path (no file:// prefix) — add it for the image manipulator.
//       const file = await photoOutput.capturePhotoToFile({}, {});
//       const compressed = await compressPhoto(`file://${file.filePath}`);
//       setPhotoUri(compressed);
//       setPhase("review");
//     } catch (e) {
//       const msg = e instanceof Error ? e.message : String(e);
//       console.error("[punch] capture failed:", e);
//       setError(`Couldn't take the photo.\n${msg}`);
//     } finally {
//       capturingRef.current = false;
//       setBusy(false);
//     }
//   }

//   async function onSubmit() {
//     if (loc.kind !== "ready" || !photoUri || busy) return;
//     setError(null);
//     setGeoAlert(null);
//     setBusy(true);
//     try {
//       await api.punch({
//         photoUri,
//         punchType,
//         latitude: loc.latitude,
//         longitude: loc.longitude,
//       });
//       setPhase("done");
//       setTimeout(() => router.back(), 1100);
//     } catch (e) {
//       if (e instanceof ApiError) {
//         setError(e.message);
//         setGeoAlert(e.geoAlert ?? null);
//       } else {
//         setError("Couldn't record your punch. Try again.");
//       }
//     } finally {
//       setBusy(false);
//     }
//   }

//   function onRetake() {
//     setPhotoUri(null);
//     setError(null);
//     setGeoAlert(null);
//     setPhase("capture");
//     setFaceDetected(false);
//   }

//   if (!hasPermission) {
//     return (
//       <SafeAreaView style={styles.permission}>
//         <Ionicons name="camera-outline" size={44} color={colors.brand} />
//         <Text style={styles.permTitle}>Camera access needed</Text>
//         <Text style={styles.permBody}>
//           Attendly records a selfie with every punch so your attendance can be verified.
//         </Text>
//         <Button label="Allow camera" onPress={requestPermission} />
//         <Button label="Cancel" variant="secondary" onPress={() => router.back()} />
//       </SafeAreaView>
//     );
//   }

//   if (!device) {
//     return (
//       <View style={styles.centered}>
//         <ActivityIndicator color={colors.brand} />
//       </View>
//     );
//   }

//   return (
//     <View style={styles.root}>
//       {phase === "capture" ? (
//         <Camera
//           style={StyleSheet.absoluteFill}
//           device={device}
//           isActive
//           outputs={outputs}
//           onPreviewStarted={() => setCameraReady(true)}
//           onPreviewStopped={() => setCameraReady(false)}
//         />
//       ) : photoUri ? (
//         <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
//       ) : null}

//       <SafeAreaView style={styles.overlay}>
//         {/* Top bar */}
//         <View style={styles.topBar}>
//           <Pressable
//             onPress={() => (phase === "review" ? onRetake() : router.back())}
//             hitSlop={12}
//             accessibilityRole="button"
//             accessibilityLabel={phase === "review" ? "Back to camera" : "Close"}
//           >
//             <Ionicons
//               name={phase === "review" ? "arrow-back" : "close"}
//               size={28}
//               color={colors.white}
//             />
//           </Pressable>
//           <Text style={styles.topTitle}>
//             {phase === "review"
//               ? "Check your photo"
//               : punchType === "IN"
//                 ? "Punch in"
//                 : "Punch out"}
//           </Text>
//           <View style={{ width: 28 }} />
//         </View>

//         {/* Face guide oval — turns green when a face is detected */}
//         {phase === "capture" ? (
//           <View
//             style={[styles.guide, faceDetected && styles.guideActive]}
//             pointerEvents="none"
//           />
//         ) : (
//           <View />
//         )}

//         {/* Bottom controls */}
//         <View style={styles.bottom}>
//           {phase === "done" ? (
//             <View style={styles.statusChip}>
//               <Ionicons name="checkmark-circle" size={18} color={colors.ok} />
//               <Text style={[styles.statusText, { color: colors.ok }]}>
//                 Punched {punchType === "IN" ? "in" : "out"}
//               </Text>
//             </View>
//           ) : (
//             <LocationRow state={loc} onRefresh={refreshLocation} />
//           )}

//           {/* Face detection status chip */}
//           {phase === "capture" && (
//             <View style={styles.statusChip}>
//               <Ionicons
//                 name={faceDetected ? "checkmark-circle" : "scan-outline"}
//                 size={16}
//                 color={faceDetected ? colors.ok : colors.white}
//               />
//               <Text style={styles.statusText}>
//                 {faceDetected ? "Face detected" : "Position your face in the frame"}
//               </Text>
//             </View>
//           )}

//           {loc.kind === "failed" && phase !== "done" ? (
//             <View style={styles.wide}>
//               <Notice>{loc.message}</Notice>
//             </View>
//           ) : null}

//           {error ? (
//             <View style={styles.wide}>
//               <Notice>
//                 {error}
//                 {geoAlert
//                   ? `\n\nNearest office: ${geoAlert.branchName} — you are ${geoAlert.distance}m away, and the limit is ${geoAlert.allowedRadius}m.`
//                   : ""}
//               </Notice>
//             </View>
//           ) : null}

//           {phase === "capture" ? (
//             <Pressable
//               onPress={onCapture}
//               disabled={busy || !cameraReady}
//               accessibilityRole="button"
//               accessibilityLabel={`Take your ${actionLabel} photo`}
//               style={({ pressed }) => [
//                 styles.shutter,
//                 { opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
//               ]}
//             >
//               {busy ? (
//                 <ActivityIndicator color={colors.brand} />
//               ) : (
//                 <View style={styles.shutterInner} />
//               )}
//             </Pressable>
//           ) : phase === "review" ? (
//             <View style={styles.reviewActions}>
//               <View style={styles.reviewButton}>
//                 <Button label="Retake" variant="secondary" onPress={onRetake} disabled={busy} />
//               </View>
//               <View style={styles.reviewButton}>
//                 <Button
//                   label={punchType === "IN" ? "Submit punch in" : "Submit punch out"}
//                   onPress={onSubmit}
//                   busy={busy}
//                   disabled={loc.kind !== "ready"}
//                 />
//               </View>
//             </View>
//           ) : null}

//           {phase === "review" && loc.kind !== "ready" ? (
//             <Text style={styles.hint}>
//               Waiting for your location before this can be submitted.
//             </Text>
//           ) : null}
//         </View>
//       </SafeAreaView>
//     </View>
//   );
// }

// function LocationRow({ state, onRefresh }: { state: LocState; onRefresh: () => void }) {
//   const pending = state.kind === "pending";
//   return (
//     <View style={styles.locRow}>
//       <View style={styles.statusChip}>
//         {pending ? (
//           <ActivityIndicator size="small" color={colors.white} />
//         ) : (
//           <Ionicons
//             name={state.kind === "ready" ? "location" : "location-outline"}
//             size={16}
//             color={state.kind === "ready" ? colors.white : colors.danger}
//           />
//         )}
//         <Text style={styles.statusText}>
//           {pending
//             ? "Finding your location…"
//             : state.kind === "ready"
//               ? "Location ready"
//               : "Location unavailable"}
//         </Text>
//       </View>

//       <Pressable
//         onPress={onRefresh}
//         disabled={pending}
//         hitSlop={10}
//         accessibilityRole="button"
//         accessibilityLabel="Refresh location"
//         style={({ pressed }) => [
//           styles.refreshBtn,
//           { opacity: pending ? 0.45 : pressed ? 0.7 : 1 },
//         ]}
//       >
//         <Ionicons name="refresh" size={15} color={colors.white} />
//         <Text style={styles.refreshText}>Refresh</Text>
//       </Pressable>
//     </View>
//   );
// }

// const styles = StyleSheet.create({
//   root: { flex: 1, backgroundColor: "#000" },
//   centered: {
//     flex: 1,
//     alignItems: "center",
//     justifyContent: "center",
//     backgroundColor: colors.bg,
//   },
//   overlay: { flex: 1, justifyContent: "space-between" },
//   topBar: {
//     flexDirection: "row",
//     alignItems: "center",
//     justifyContent: "space-between",
//     paddingHorizontal: spacing.lg,
//     paddingVertical: spacing.md,
//   },
//   topTitle: { ...type.heading, color: colors.white, fontSize: 17 },
//   guide: {
//     alignSelf: "center",
//     width: 250,
//     height: 320,
//     borderRadius: 140,
//     borderWidth: 3,
//     borderColor: "rgba(255,255,255,0.55)",
//   },
//   guideActive: {
//     borderColor: colors.ok,
//     borderWidth: 4,
//   },
//   bottom: {
//     alignItems: "center",
//     gap: spacing.lg,
//     paddingBottom: spacing.xl,
//     paddingHorizontal: spacing.lg,
//   },
//   wide: { alignSelf: "stretch" },
//   locRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
//   statusChip: {
//     flexDirection: "row",
//     alignItems: "center",
//     gap: spacing.sm,
//     backgroundColor: "rgba(0,0,0,0.6)",
//     paddingHorizontal: spacing.lg,
//     paddingVertical: spacing.sm,
//     borderRadius: radius.pill,
//   },
//   statusText: { ...type.small, color: colors.white, fontWeight: "600" },
//   refreshBtn: {
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 5,
//     backgroundColor: "rgba(255,255,255,0.18)",
//     borderWidth: 1,
//     borderColor: "rgba(255,255,255,0.35)",
//     paddingHorizontal: spacing.md,
//     paddingVertical: spacing.sm,
//     borderRadius: radius.pill,
//   },
//   refreshText: { ...type.small, color: colors.white, fontWeight: "600", fontSize: 12 },
//   shutter: {
//     width: 78,
//     height: 78,
//     borderRadius: radius.pill,
//     backgroundColor: colors.white,
//     alignItems: "center",
//     justifyContent: "center",
//     borderWidth: 4,
//     borderColor: "rgba(255,255,255,0.4)",
//   },
//   shutterInner: { width: 60, height: 60, borderRadius: radius.pill, backgroundColor: colors.brand },
//   reviewActions: { flexDirection: "row", gap: spacing.md, alignSelf: "stretch" },
//   reviewButton: { flex: 1 },
//   hint: { ...type.small, color: colors.white, opacity: 0.75, textAlign: "center" },
//   permission: {
//     flex: 1,
//     backgroundColor: colors.bg,
//     padding: spacing.xl,
//     justifyContent: "center",
//     gap: spacing.md,
//   },
//   permTitle: { ...type.title, color: colors.ink },
//   permBody: { ...type.body, color: colors.inkSoft, lineHeight: 21, marginBottom: spacing.sm },
// });


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import {
  Camera,
  CommonResolutions,
  useCameraDevice,
  useCameraPermission,
  usePhotoOutput,
} from "react-native-vision-camera";
import { createFaceDetectorOutput, type Face } from "react-native-vision-camera-face-detector";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { api, ApiError, Branch, newPunchId } from "../src/api/client";
import { useAuth } from "../src/auth/AuthContext";
import { acquireLocation, compressPhoto, LocationProblem, openAppSettings, PunchPrepError, turnOnLocation } from "../src/lib/punch";
import { Button, Notice } from "../src/components/ui";
import { colors, radius, spacing, type } from "../src/theme";

type LocState =
  | { kind: "pending" }
  | { kind: "ready"; latitude: number; longitude: number }
  | { kind: "failed"; message: string; reason?: LocationProblem; canAskAgain?: boolean };

function failedState(e: unknown): LocState {
  return e instanceof PunchPrepError
    ? { kind: "failed", message: e.message, reason: e.reason, canAskAgain: e.canAskAgain }
    : { kind: "failed", message: "Couldn't determine your location." };
}

type Phase = "capture" | "review" | "done";

/** Nearest-branch result after client-side distance check. */
type GeoCheck =
  | { inRange: true; branchName: string; distance: number; allowed: number }
  | { inRange: false; branchName: string; distance: number; allowed: number }
  | null; // branches not loaded yet

const AUTO_REFRESH_MS = 10_000; // re-check location every 10s

// ─── Face detection ────────────────────────────────────────────────────────────

/**
 * What the face guide shows:
 *   searching  no face yet (white oval)
 *   ok         exactly one face, close enough (green oval, shutter enabled)
 *   far        a face, but too small in frame: "move closer" (amber)
 *   many       more than one face (amber)
 *   off        detector unavailable on this phone: guide stays neutral and the
 *              shutter is not blocked, so nobody is ever locked out of punching
 */
type FaceState = "searching" | "ok" | "far" | "many" | "off";

/** A face must span at least this share of the frame's shorter side. */
const MIN_FACE_RATIO = 0.28;
/** Drop back to "searching" only after this long without a face (no flicker). */
const FACE_LOST_MS = 600;
/** If the detector never reports within this time, stop blocking the shutter. */
const DETECTOR_TIMEOUT_MS = 5000;
/** After a failed capture, how long to wait for the camera before the one retry. */
const CAPTURE_RETRY_WAIT_MS = 3000;
/** Stable module-level constant: an inline object would recreate the photo
 *  output on every render and reconfigure (and close) the camera. */
const PHOTO_RESOLUTION = CommonResolutions.FHD_4_3;

function classifyFaces(faces: Face[]): FaceState {
  if (faces.length === 0) return "searching";
  if (faces.length > 1) return "many";
  const f = faces[0];
  // Orientation-independent: compare against the frame's shorter side
  const shortSide = Math.min(f.frameWidth, f.frameHeight) || 1;
  const faceSize = Math.max(f.bounds.width, f.bounds.height);
  return faceSize / shortSide >= MIN_FACE_RATIO ? "ok" : "far";
}

const FACE_COPY: Record<FaceState, { text: string; icon: keyof typeof Ionicons.glyphMap; color: string }> = {
  searching: { text: "Position your face in the oval", icon: "scan-outline", color: colors.white },
  ok: { text: "Face detected", icon: "checkmark-circle", color: colors.ok },
  far: { text: "Move a little closer", icon: "resize-outline", color: "#F5B544" },
  many: { text: "Only one face, please", icon: "people-outline", color: "#F5B544" },
  off: { text: "Keep your face inside the oval", icon: "scan-outline", color: colors.white },
};

/**
 * Punch capture, in two steps: frame and shoot, then confirm before it is
 * recorded. A punch is not editable afterwards, so the review step exists to
 * stop a bad frame becoming a permanent attendance record.
 *
 * GPS acquisition starts on mount, in parallel with the camera warming up,
 * because the server rejects any punch without coordinates and a cold fix can
 * take 10-20s.
 */
export default function PunchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { type, sessionNumber } = useLocalSearchParams<{ type: "IN" | "OUT"; sessionNumber?: string }>();
  const punchType: "IN" | "OUT" = type === "OUT" ? "OUT" : "IN";
  const sessionNum = sessionNumber ? parseInt(sessionNumber, 10) : undefined;
  const actionLabel = punchType === "IN" ? "punch in" : "punch out";

  const { hasPermission, requestPermission } = useCameraPermission();
  // Front (selfie) by default; the flip button switches to the back camera
  const [position, setPosition] = useState<"front" | "back">("front");
  const frontDevice = useCameraDevice("front");
  const backDevice = useCameraDevice("back");
  // Fall back to whichever camera exists (a phone or tablet with only one)
  const device = position === "front" ? frontDevice ?? backDevice : backDevice ?? frontDevice;
  const facing: "front" | "back" = device != null && device === frontDevice ? "front" : "back";
  const canFlip = frontDevice != null && backDevice != null;
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");

  // ── Face detection ──
  const [faceState, setFaceState] = useState<FaceState>("searching");
  // Refs so the detector callback (created once) never needs to change
  const faceStateRef = useRef<FaceState>("searching");
  const lastFaceAt = useRef(0);
  const detectorHeard = useRef(false);
  const capturingRef = useRef(false);

  // Set from several signals (session start, preview start, first detector
  // frame); the ref skips repeat renders once ready.
  const cameraReadyRef = useRef(false);
  const markCameraReady = useCallback(() => {
    if (cameraReadyRef.current) return;
    cameraReadyRef.current = true;
    setCameraReady(true);
  }, []);
  // The camera closed (app paused, or another app took it): block the shutter
  // until it is running again, or the capture fails with "camera is closed".
  const markCameraStopped = useCallback(() => {
    cameraReadyRef.current = false;
    setCameraReady(false);
  }, []);
  useEffect(() => {
    cameraReadyRef.current = cameraReady; // keep in sync when it's reset to false
  }, [cameraReady]);

  // Preview "re-fit". CameraX adds its TextureView inside the preview view after
  // React Native has laid the screen out, and RN only re-measures a native
  // view's children when that view's frame changes. With an unchanged frame the
  // picture kept a stale size and filled only the top half of the screen. So
  // the preview starts 1pt short and snaps to full size once the camera is
  // running: that frame change makes RN measure and lay out the TextureView.
  const [previewFitted, setPreviewFitted] = useState(false);
  useEffect(() => {
    if (!cameraReady) {
      setPreviewFitted(false);
      return;
    }
    const t = setTimeout(() => setPreviewFitted(true), 120);
    return () => clearTimeout(t);
  }, [cameraReady]);

  const setFace = useCallback((next: FaceState) => {
    if (faceStateRef.current === next) return; // skip no-op renders
    faceStateRef.current = next;
    setFaceState(next);
  }, []);

  // Created once per camera (front/back). Don't use the library's
  // useFaceDetectorOutput hook: its memo depends on a fresh options object, so
  // it rebuilds the native output on every render, which reconfigures and
  // closes the camera session.
  const faceOutput = useMemo(
    () =>
      createFaceDetectorOutput({
        performanceMode: "fast",
        minFaceSize: 0.15,
        cameraFacing: facing,
        outputResolution: "preview",
        onFacesDetected: (faces) => {
          detectorHeard.current = true;
          // Frames arriving prove the camera is running
          markCameraReady();
          if (capturingRef.current || faceStateRef.current === "off") return;
          const next = classifyFaces(faces);
          const now = Date.now();
          if (next === "searching") {
            // Brief misses (blink, head turn) don't flip the oval back
            if (now - lastFaceAt.current < FACE_LOST_MS) return;
          } else {
            lastFaceAt.current = now;
          }
          setFace(next);
        },
        onError: (e) => {
          console.warn("[punch] face detector error:", e);
          setFace("off");
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [facing],
  );

  // Photo output: stable because its options are module-level constants
  const photoOutput = usePhotoOutput({ targetResolution: PHOTO_RESOLUTION, quality: 0.9 });
  const outputs = useMemo(() => [photoOutput, faceOutput], [photoOutput, faceOutput]);

  // Detector never reported (unsupported phone, ML model missing): don't block punching
  useEffect(() => {
    if (!cameraReady) return;
    const t = setTimeout(() => {
      if (!detectorHeard.current) setFace("off");
    }, DETECTOR_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [cameraReady, setFace]);

  // Release the camera while the app is in the background
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => setAppActive(st === "active"));
    return () => sub.remove();
  }, []);

  const [loc, setLoc] = useState<LocState>({ kind: "pending" });
  const [phase, setPhase] = useState<Phase>("capture");
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Shown while a punch is being sent again after a connection problem
  const [retryNote, setRetryNote] = useState<string | null>(null);
  // This phone was signed out (e.g. signed in on another phone)
  const [signedOut, setSignedOut] = useState(false);
  const { signOut } = useAuth();
  // One id for this screen's punch, however many times it is sent
  const [punchId] = useState(newPunchId);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const [geoAlert, setGeoAlert] = useState<ApiError["geoAlert"]>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [geoCheck, setGeoCheck] = useState<GeoCheck>(null);
  // Admin let this employee punch outside the office geo-fence (field / remote staff)
  const [punchAnywhere, setPunchAnywhere] = useState(false);

  // ── Fetch branches (and the punch-anywhere permission) on mount ──
  useEffect(() => {
    api.branches().then((r) => setBranches(r.branches)).catch(() => {});
    api.status().then((st) => setPunchAnywhere(!!st.punchAnywhere)).catch(() => {});
  }, []);

  // ── Recompute distance whenever location or branches change ──
  useEffect(() => {
    if (loc.kind !== "ready" || branches.length === 0) {
      setGeoCheck(null);
      return;
    }
    const nearest = findNearest(loc.latitude, loc.longitude, branches);
    setGeoCheck(nearest);
  }, [loc, branches]);

  const refreshLocation = useCallback(async () => {
    setLoc({ kind: "pending" });
    setError(null);
    try {
      const fix = await acquireLocation();
      setLoc({ kind: "ready", ...fix });
    } catch (e) {
      setLoc(failedState(e));
    }
  }, []);

  // ── Initial location fix ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const fix = await acquireLocation();
        if (!cancelled) setLoc({ kind: "ready", ...fix });
      } catch (e) {
        if (!cancelled) setLoc(failedState(e));
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Auto-refresh location every 10s while not done ──
  useEffect(() => {
    if (phase === "done") return;
    const id = setInterval(async () => {
      try {
        // silent: a prompt here would pause the app and close the camera
        const fix = await acquireLocation({ silent: true });
        setLoc({ kind: "ready", ...fix });
      } catch {
        // keep previous location if refresh fails silently
      }
    }, AUTO_REFRESH_MS);
    return () => clearInterval(id);
  }, [phase]);

  // Back from Settings (or the location popup) with no fix yet → try again straight away
  const locRef = useRef(loc);
  locRef.current = loc;
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active" && locRef.current.kind === "failed") refreshLocation();
    });
    return () => sub.remove();
  }, [refreshLocation]);

  async function fixLocation() {
    if (loc.kind !== "failed") return;
    if (loc.reason === "denied" && loc.canAskAgain === false) {
      await openAppSettings();
      return;
    }
    if (loc.reason === "off") {
      const accepted = await turnOnLocation();
      if (accepted) refreshLocation();
      return;
    }
    refreshLocation();
  }

  const outOfRange = !punchAnywhere && geoCheck !== null && !geoCheck.inRange;
  // A face must be in the oval, unless the detector isn't working on this phone
  const faceBlocked = faceState !== "ok" && faceState !== "off";

  /** Take the photo; if the camera was interrupted, wait for it and try once more. */
  async function takePhoto() {
    try {
      return await photoOutput.capturePhotoToFile({}, {});
    } catch (e) {
      console.warn("[punch] capture failed, retrying once:", e);
      const giveUpAt = Date.now() + CAPTURE_RETRY_WAIT_MS;
      do {
        await new Promise((resolve) => setTimeout(resolve, 300));
      } while (!cameraReadyRef.current && Date.now() < giveUpAt);
      return photoOutput.capturePhotoToFile({}, {});
    }
  }

  async function onCapture() {
    if (busy || !cameraReady || faceBlocked) return;
    setError(null);
    setBusy(true);
    capturingRef.current = true; // no face re-renders mid-capture
    try {
      // filePath is a bare filesystem path; the image manipulator wants a file:// URI
      const original = `file://${(await takePhoto()).filePath}`;
      let uri = original;
      try {
        // Already mirrored by Vision Camera (mirrorMode 'auto' on the front camera)
        uri = await compressPhoto(original, { mirror: false });
      } catch (e) {
        // e.g. a phone low on memory: the photo itself is fine, so use it as is
        console.warn("[punch] compress failed, using the original photo:", e);
      }
      setPhotoUri(uri);
      setPhase("review");
    } catch (e) {
      console.warn("[punch] capture failed:", e);
      setError("Couldn't take the photo. Try again.");
    } finally {
      capturingRef.current = false;
      setBusy(false);
    }
  }

  async function onSubmit() {
    if (loc.kind !== "ready" || !photoUri || busy) return;
    setError(null);
    setGeoAlert(null);
    setBusy(true);
    try {
      await api.punch({
        photoUri,
        punchType,
        latitude: loc.latitude,
        longitude: loc.longitude,
        sessionNumber: sessionNum ?? 0,
        punchId,
      }, (attempt, total) => {
        if (mountedRef.current) setRetryNote(`Weak connection. Trying again (${attempt} of ${total})…`);
        return mountedRef.current; // screen closed: stop trying
      });
      if (!mountedRef.current) return; // closed meanwhile: router.back() would close the wrong screen
      setPhase("done");
      setTimeout(() => router.back(), 1100);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setSignedOut(true);
        setError("Your punch was not saved because you are signed out on this phone. Sign in again, then punch.");
      } else if (e instanceof ApiError && e.retryable) {
        setError("We couldn't confirm your punch. Check your internet and tap Submit again. It won't be recorded twice.");
      } else if (e instanceof ApiError) {
        setError(e.message);
        setGeoAlert(e.geoAlert ?? null);
      } else {
        setError("Couldn't record your punch. Try again.");
      }
    } finally {
      setRetryNote(null);
      setBusy(false);
    }
  }

  function flipCamera() {
    if (busy || !canFlip) return;
    setCameraReady(false); // shutter waits for the new camera's preview
    lastFaceAt.current = 0;
    detectorHeard.current = false; // the new detector gets its own 5s grace
    if (faceStateRef.current !== "off") setFace("searching");
    setPosition((p) => (p === "front" ? "back" : "front"));
  }

  function onRetake() {
    setPhotoUri(null);
    setError(null);
    setGeoAlert(null);
    setCameraReady(false);
    lastFaceAt.current = 0;
    if (faceStateRef.current !== "off") setFace("searching");
    setPhase("capture");
  }

  if (!hasPermission) {
    return (
      <SafeAreaView style={styles.permission}>
        <Ionicons name="camera-outline" size={44} color={colors.brand} />
        <Text style={styles.permTitle}>Camera access needed</Text>
        <Text style={styles.permBody}>
          Attendly records a selfie with every punch so your attendance can be verified.
        </Text>
        <Button label="Allow camera" onPress={requestPermission} />
        <Button label="Cancel" variant="secondary" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  if (!device) {
    return (
      <SafeAreaView style={styles.permission}>
        <ActivityIndicator color={colors.brand} />
        <Text style={styles.permBody}>Starting the camera…</Text>
        <Button label="Cancel" variant="secondary" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  const face = FACE_COPY[faceState];

  return (
    <View style={styles.root}>
      {phase === "capture" ? (
        <Camera
          style={[StyleSheet.absoluteFill, !previewFitted && styles.previewUnfitted]}
          device={device}
          isActive={appActive}
          outputs={outputs}
          // TextureView: resizes with its parent. The default SurfaceView could
          // be sized mid-way through this screen's slide-in and stay stuck,
          // showing the preview in only the top half of the screen.
          implementationMode="compatible"
          resizeMode="cover"
          // Readiness from the session too: on some phones the preview view's
          // own start event never reaches JS, which left the shutter disabled.
          onStarted={markCameraReady}
          onStopped={markCameraStopped}
          onPreviewStarted={markCameraReady}
          onPreviewStopped={markCameraStopped}
          onError={(e) => {
            console.warn("[punch] camera error:", e);
            setCameraError("The camera stopped. Close this screen and try again.");
          }}
        />
      ) : photoUri ? (
        <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : null}

      <SafeAreaView style={styles.overlay}>
        <View style={styles.topBar}>
          <Pressable
            onPress={() => (phase === "review" ? onRetake() : router.back())}
            disabled={phase === "review" && busy}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={phase === "review" ? "Back to camera" : "Close"}
          >
            <Ionicons name={phase === "review" ? "arrow-back" : "close"} size={28} color={colors.white} />
          </Pressable>
          <Text style={styles.topTitle}>
            {phase === "review"
              ? "Check your photo"
              : sessionNum
                ? `Session ${sessionNum} — ${punchType === "IN" ? "Punch in" : "Punch out"}`
                : punchType === "IN"
                  ? "Punch in"
                  : "Punch out"}
          </Text>
          {phase === "capture" && canFlip ? (
            <Pressable
              onPress={flipCamera}
              disabled={busy}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={facing === "front" ? "Switch to back camera" : "Switch to front camera"}
              style={({ pressed }) => [styles.flipBtn, { opacity: busy ? 0.4 : pressed ? 0.7 : 1 }]}
            >
              <Ionicons name="camera-reverse-outline" size={24} color={colors.white} />
            </Pressable>
          ) : (
            <View style={{ width: 28 }} />
          )}
        </View>

        {phase === "capture" ? (
          <View style={styles.guideWrap} pointerEvents="none">
            <View
              style={[
                styles.guide,
                faceState === "ok" && styles.guideOk,
                (faceState === "far" || faceState === "many") && styles.guideWarn,
              ]}
            />
            <View style={styles.statusChip} accessibilityLiveRegion="polite">
              {cameraReady ? (
                <Ionicons name={face.icon} size={16} color={face.color} />
              ) : (
                <ActivityIndicator size="small" color={colors.white} />
              )}
              <Text style={[styles.statusText, { color: cameraReady ? face.color : colors.white }]}>
                {cameraReady ? face.text : "Starting camera…"}
              </Text>
            </View>
          </View>
        ) : (
          <View />
        )}

        <View style={styles.bottom}>
          {phase === "done" ? (
            <View style={styles.statusChip}>
              <Ionicons name="checkmark-circle" size={18} color={colors.ok} />
              <Text style={[styles.statusText, { color: colors.ok }]}>
                Punched {punchType === "IN" ? "in" : "out"}{geoCheck?.branchName ? ` at ${geoCheck.branchName}` : ""}
              </Text>
            </View>
          ) : (
            <LocationRow state={loc} onRefresh={refreshLocation} />
          )}

          {/* Distance status chip */}
          {geoCheck && phase !== "done" ? (
            <View style={[styles.distanceChip, geoCheck.inRange || punchAnywhere ? styles.distanceOk : styles.distanceFar]}>
              <Ionicons
                name={geoCheck.inRange || punchAnywhere ? "checkmark-circle" : "warning"}
                size={16}
                color={geoCheck.inRange || punchAnywhere ? colors.ok : colors.danger}
              />
              <Text style={[styles.distanceText, { color: geoCheck.inRange || punchAnywhere ? colors.ok : colors.danger }]}>
                {geoCheck.inRange
                  ? `${geoCheck.distance}m from ${geoCheck.branchName} (within ${geoCheck.allowed}m)`
                  : punchAnywhere
                    ? `Away from office (${formatKm(geoCheck.distance)} from ${geoCheck.branchName}) — you can punch from anywhere`
                    : `${geoCheck.distance}m from ${geoCheck.branchName} — move within ${geoCheck.allowed}m to punch`}
              </Text>
            </View>
          ) : null}

          {loc.kind === "failed" && phase !== "done" ? (
            <View style={styles.wide}>
              <LocationHelp state={loc} onFix={fixLocation} />
            </View>
          ) : null}

          {cameraError && phase === "capture" ? (
            <View style={styles.wide}>
              <Notice>{cameraError}</Notice>
            </View>
          ) : null}

          {error ? (
            <View style={styles.wide}>
              <Notice>
                {error}
                {geoAlert
                  ? `\n\nNearest office: ${geoAlert.branchName} — you are ${geoAlert.distance}m away, and the limit is ${geoAlert.allowedRadius}m.`
                  : ""}
              </Notice>
            </View>
          ) : null}

          {signedOut ? (
            <View style={styles.wide}>
              <Button label="Sign in again" onPress={signOut} />
            </View>
          ) : null}

          {retryNote ? <Text style={styles.hint} accessibilityLiveRegion="polite">{retryNote}</Text> : null}

          {phase === "capture" ? (
            <Pressable
              onPress={onCapture}
              disabled={busy || outOfRange || !cameraReady || faceBlocked}
              accessibilityRole="button"
              accessibilityLabel={`Take your ${actionLabel} photo`}
              accessibilityHint={faceBlocked ? "Enabled once your face is in the oval" : undefined}
              style={({ pressed }) => [
                styles.shutter,
                faceState === "ok" && styles.shutterReady,
                { opacity: busy || outOfRange || !cameraReady || faceBlocked ? 0.35 : pressed ? 0.85 : 1 },
              ]}
            >
              {busy ? <ActivityIndicator color={colors.brand} /> : <View style={styles.shutterInner} />}
            </Pressable>
          ) : phase === "review" ? (
            <View style={styles.reviewActions}>
              <View style={styles.reviewButton}>
                <Button label="Retake" variant="secondary" onPress={onRetake} disabled={busy} />
              </View>
              <View style={styles.reviewButton}>
                <Button
                  label={punchType === "IN" ? "Submit punch in" : "Submit punch out"}
                  onPress={onSubmit}
                  busy={busy}
                  disabled={loc.kind !== "ready" || outOfRange}
                />
              </View>
            </View>
          ) : null}

          {phase === "review" && loc.kind !== "ready" ? (
            <Text style={styles.hint}>Waiting for your location before this can be submitted.</Text>
          ) : null}
        </View>
      </SafeAreaView>

      {/* The app uses dark system-bar icons (light theme). Over the camera that
          is unreadable, so: white status-bar icons here, and a soft light strip
          behind the navigation buttons so they stay visible over any photo. */}
      <StatusBar style="light" />
      <View pointerEvents="none" style={[styles.navScrim, { height: insets.bottom }]} />
    </View>
  );
}

function LocationRow({ state, onRefresh }: { state: LocState; onRefresh: () => void }) {
  const pending = state.kind === "pending";
  return (
    <View style={styles.locRow}>
      <View style={styles.statusChip}>
        {pending ? (
          <ActivityIndicator size="small" color={colors.white} />
        ) : (
          <Ionicons
            name={state.kind === "ready" ? "location" : "location-outline"}
            size={16}
            color={state.kind === "ready" ? colors.white : colors.danger}
          />
        )}
        <Text style={styles.statusText}>
          {pending
            ? "Finding your location…"
            : state.kind === "ready"
              ? "Location ready"
              : "Location unavailable"}
        </Text>
      </View>

      <Pressable
        onPress={onRefresh}
        disabled={pending}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Refresh location"
        style={({ pressed }) => [
          styles.refreshBtn,
          { opacity: pending ? 0.45 : pressed ? 0.7 : 1 },
        ]}
      >
        <Ionicons name="refresh" size={15} color={colors.white} />
        <Text style={styles.refreshText}>Refresh</Text>
      </Pressable>
    </View>
  );
}

/**
 * What's wrong with the location and a button that fixes it where Android
 * allows: the system "Turn on location?" popup, the app's permission prompt,
 * or the app's page in Settings after "Don't ask again".
 */
function LocationHelp({ state, onFix }: { state: Extract<LocState, { kind: "failed" }>; onFix: () => void }) {
  const blocked = state.reason === "denied" && state.canAskAgain === false;
  const title =
    state.reason === "off" ? "Location is off"
      : state.reason === "denied" ? "Location isn't allowed"
        : "Couldn't find your location";
  const body =
    state.reason === "off" ? "Your location is saved with every punch, so it has to be on."
      : blocked ? "Open Settings → Permissions → Location → Allow, then come back here."
        : state.message;
  const label =
    state.reason === "off" ? "Turn on location"
      : blocked ? "Open app settings"
        : state.reason === "denied" ? "Allow location"
          : "Try again";
  return (
    <View style={styles.helpBox}>
      <View style={styles.helpHead}>
        <Ionicons name="location-outline" size={18} color={colors.white} />
        <Text style={styles.helpTitle}>{title}</Text>
      </View>
      <Text style={styles.helpBody}>{body}</Text>
      <Pressable
        onPress={onFix}
        accessibilityRole="button"
        style={({ pressed }) => [styles.helpBtn, { opacity: pressed ? 0.85 : 1 }]}
      >
        <Text style={styles.helpBtnText}>{label}</Text>
      </Pressable>
    </View>
  );
}

function formatKm(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m}m`;
}

// ─── Geo helpers ───────────────────────────────────────────────────────────────

/** Haversine distance in metres between two lat/lng points. */
function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000; // Earth radius in metres
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/** Find the nearest branch and check whether the user is within its radius. */
function findNearest(lat: number, lon: number, branches: Branch[]): GeoCheck {
  let best: { name: string; dist: number; allowed: number } | null = null;
  for (const b of branches) {
    const bLat = parseFloat(b.latitude);
    const bLon = parseFloat(b.longitude);
    if (isNaN(bLat) || isNaN(bLon)) continue;
    const dist = haversine(lat, lon, bLat, bLon);
    if (!best || dist < best.dist) {
      best = { name: b.name, dist, allowed: b.radius };
    }
  }
  if (!best) return null;
  return {
    inRange: best.dist <= best.allowed,
    branchName: best.name,
    distance: best.dist,
    allowed: best.allowed,
  };
}

// ─── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg },
  overlay: { flex: 1, justifyContent: "space-between" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  topTitle: { ...type.heading, color: colors.white, fontSize: 17 },
  guideWrap: { alignItems: "center", gap: spacing.md },
  // See the preview re-fit note in PunchScreen: 1pt short until the camera runs
  previewUnfitted: { bottom: 1 },
  flipBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.35)",
    marginRight: -6,
  },
  navScrim: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "rgba(255,255,255,0.82)" },
  guide: {
    alignSelf: "center",
    width: 250,
    height: 320,
    borderRadius: 140,
    borderWidth: 3,
    borderColor: "rgba(255,255,255,0.55)",
  },
  guideOk: { borderColor: "#22C55E", borderWidth: 4 },
  guideWarn: { borderColor: "#F5B544", borderWidth: 4 },
  shutterReady: { borderColor: "#22C55E" },
  bottom: {
    alignItems: "center",
    gap: spacing.lg,
    paddingBottom: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  wide: { alignSelf: "stretch" },
  locRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  statusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  statusText: { ...type.small, color: colors.white, fontWeight: "600" },
  refreshBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  refreshText: { ...type.small, color: colors.white, fontWeight: "600", fontSize: 12 },
  shutter: {
    width: 78,
    height: 78,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 4,
    borderColor: "rgba(255,255,255,0.4)",
  },
  shutterInner: { width: 60, height: 60, borderRadius: radius.pill, backgroundColor: colors.brand },
  reviewActions: { flexDirection: "row", gap: spacing.md, alignSelf: "stretch" },
  reviewButton: { flex: 1 },
  hint: { ...type.small, color: colors.white, opacity: 0.75, textAlign: "center" },
  permission: {
    flex: 1,
    backgroundColor: colors.bg,
    padding: spacing.xl,
    justifyContent: "center",
    gap: spacing.md,
  },
  permTitle: { ...type.title, color: colors.ink },
  permBody: { ...type.body, color: colors.inkSoft, lineHeight: 21, marginBottom: spacing.sm },
  distanceChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    alignSelf: "center",
  },
  distanceOk: { backgroundColor: colors.okTint },
  distanceFar: { backgroundColor: colors.dangerTint },
  distanceText: { ...type.small, fontWeight: "600", fontSize: 12, flexShrink: 1 },
  helpBox: {
    backgroundColor: "rgba(20,20,28,0.92)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  helpHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  helpTitle: { ...type.heading, color: colors.white, fontWeight: "700" },
  helpBody: { ...type.small, color: "rgba(255,255,255,0.8)", lineHeight: 19 },
  helpBtn: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: "center",
    marginTop: spacing.xs,
  },
  helpBtnText: { ...type.body, color: colors.brand, fontWeight: "700" },
});
