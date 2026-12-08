import type { FaceObservation } from "../features/visitors/captureQuality";

export interface VisitorIdScanResult {
  rawText: string;
  fullName: string;
  idType: string;
  idNumber: string;
  summary: string;
  candidates: string[];
}

const ID_TYPE_MATCHERS: Array<[RegExp, string]> = [
  [/DRIVER'?S\s+LICENSE|LAND\s+TRANSPORTATION\s+OFFICE|\bLTO\b/i, "Driver's License"],
  [/PHILIPPINE\s+IDENTIFICATION|\bPHILSYS\b|PAMBANSANG\s+PAGKAKAKILANLAN/i, "PhilSys National ID"],
  [/UNIFIED\s+MULTI-?PURPOSE|\bUMID\b/i, "UMID"],
  [/\bPASSPORT\b/i, "Passport"],
  [/PROFESSIONAL\s+REGULATION\s+COMMISSION|\bPRC\b/i, "PRC ID"],
  [/POSTAL\s+IDENTIFICATION|POSTAL\s+ID/i, "Postal ID"],
  [/\bCOMELEC\b|VOTER'?S\s+ID/i, "Voter's ID"],
  [/SOCIAL\s+SECURITY\s+SYSTEM|\bSSS\b/i, "SSS ID"],
  [/\bPHILHEALTH\b/i, "PhilHealth ID"],
  [/TAX\s+IDENTIFICATION|\bTIN\b/i, "TIN ID"],
  [/SENIOR\s+CITIZEN/i, "Senior Citizen ID"],
  [/PERSON\s+WITH\s+DISABILITY|\bPWD\b/i, "PWD ID"],
];

const BOILERPLATE_RE =
  /REPUBLIC\s+OF\s+THE\s+PHILIPPINES|DEPARTMENT\s+OF|LAND\s+TRANSPORTATION|DRIVER'?S\s+LICENSE|NATIONALITY|DATE\s+OF\s+BIRTH|BIRTH\s*DATE|EXPIRATION|AGENCY\s+CODE|BLOOD\s+TYPE|EYES\s+COLOR|RESTRICTIONS|CONDITIONS|ADDRESS|SIGNATURE|ASSISTANT\s+SECRETARY|PHILIPPINE\s+IDENTIFICATION|PAMBANSANG|UNIFIED\s+MULTI|LAST\s*NAME|FIRST\s*NAME|MIDDLE\s*NAME|GIVEN\s*NAME|SURNAME|BARANGAY|DISTRICT|CITY|MUNICIPALITY|PROVINCE|REGION|STREET/i;

function cleanOcrLine(line: string): string {
  return line
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeName(value: string): string {
  const cleaned = cleanOcrLine(value)
    .replace(/^[^A-Za-z]+/, "")
    .replace(/[^A-Za-z.\s,'-]+$/g, "")
    .trim();
  if (cleaned.length < 2 || cleaned.length > 80 || !/[A-Za-z]{2,}/.test(cleaned)) {
    return "";
  }
  return cleaned;
}

function extractIdType(text: string): string {
  for (const [pattern, label] of ID_TYPE_MATCHERS) {
    if (pattern.test(text)) return label;
  }
  return "";
}

function extractIdNumber(lines: string[], fullText: string): string {
  // Prefer specific Philippine ID number formats before falling back to labeled lines.
  const specificPatterns = [
    /\b[A-Z]\d{2}-\d{2}-\d{6}\b/i, // LTO Driver's License
    /\b\d{4}-\d{4}-\d{4}-\d{4}\b/, // PhilSys PCN
    /\b\d{4}-\d{7}-\d\b/, // UMID / CRN
    /\b[A-Z]\d{7}[A-Z]\b/i, // Philippine Passport
  ];
  for (const pattern of specificPatterns) {
    const match = fullText.match(pattern);
    if (match) return match[0].toUpperCase();
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const inlineLabel = line.match(
      /(?:LICENSE\s*NO\.?|ID\s*(?:NO\.?|NUMBER)|CRN|PCN|PASSPORT\s*NO\.?|TIN|SSS\s*NO\.?)[:\s#-]*([A-Z0-9][A-Z0-9-]{4,22})/i,
    );
    if (inlineLabel?.[1] && /\d/.test(inlineLabel[1])) {
      return inlineLabel[1].toUpperCase();
    }
    if (
      /(?:LICENSE\s*NO\.?|ID\s*(?:NO\.?|NUMBER)|CRN|PCN|PASSPORT\s*NO\.?)/i.test(line) &&
      i + 1 < lines.length
    ) {
      const nextToken = lines[i + 1].match(/\b[A-Z0-9][A-Z0-9-]{5,22}\b/i);
      if (nextToken && /\d/.test(nextToken[0]) && !/^\d{4}[-/]\d{2}[-/]\d{2}$/.test(nextToken[0])) {
        return nextToken[0].toUpperCase();
      }
    }
  }

  const hyphenated = fullText.match(/\b[A-Z0-9]{1,5}(?:-[A-Z0-9]{2,7}){1,3}\b/g);
  if (hyphenated) {
    const candidate = hyphenated.find(
      (token) => /\d/.test(token) && !/^\d{4}-\d{2}-\d{2}$/.test(token),
    );
    if (candidate) return candidate.toUpperCase();
  }
  return "";
}

function isLikelyNameLine(line: string): boolean {
  if (!line || /\d/.test(line) || BOILERPLATE_RE.test(line)) return false;
  const words = line.replace(/,/g, " ").trim().split(/\s+/).filter(Boolean);
  return words.length >= 2 && words.every((word) => /^[A-Za-z][A-Za-z'.-]*$/.test(word));
}

function extractFullName(lines: string[]): string {
  // 1. Check explicit name header lines (e.g., LTO "Last Name, First Name, Middle Name" above value)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const inlineMatch = line.match(
      /^(?:FULL\s*NAME|NAME)\s*[:\-]\s*(.+)$/i,
    );
    if (inlineMatch?.[1]) {
      const candidate = sanitizeName(inlineMatch[1]);
      if (candidate && isLikelyNameLine(candidate)) return candidate;
    }
    if (/LAST\s*NAME.*FIRST\s*NAME|SURNAME.*GIVEN\s*NAME|^FULL\s*NAME$|^NAME$/i.test(line)) {
      for (let j = i + 1; j <= Math.min(i + 2, lines.length - 1); j++) {
        const candidate = sanitizeName(lines[j]);
        if (candidate && isLikelyNameLine(candidate)) return candidate;
      }
    }
  }

  // 2. Check separate Surname / Given Names / Middle Name labels (e.g., PhilSys / Passport)
  let lastName = "";
  let givenNames = "";
  let middleName = "";
  for (let i = 0; i < lines.length - 1; i++) {
    const label = lines[i];
    const next = sanitizeName(lines[i + 1]);
    if (!next || !/^[A-Za-z\s'.-]+$/.test(next) || BOILERPLATE_RE.test(next)) continue;
    if (/GITNANG\s*APELYIDO|MIDDLE\s*NAME/i.test(label)) {
      middleName = next;
    } else if (/MGA\s*PANGALAN|GIVEN\s*NAMES?|FIRST\s*NAME/i.test(label)) {
      givenNames = next;
    } else if (/APELYIDO|LAST\s*NAME|SURNAME/i.test(label) && !/FIRST|GIVEN|MIDDLE|GITNANG/i.test(label)) {
      lastName = next;
    }
  }
  if (lastName && givenNames) {
    const combined = sanitizeName(
      `${lastName}, ${givenNames}${middleName ? ` ${middleName}` : ""}`,
    );
    if (combined) return combined;
  }

  // 3. Look for "LAST, FIRST MIDDLE" uppercase format
  for (const line of lines) {
    const cleaned = sanitizeName(line);
    if (
      cleaned &&
      /^[A-Z][A-Z'.-\s]{1,30},\s+[A-Z][A-Z'.-\s]{1,50}$/.test(cleaned) &&
      isLikelyNameLine(cleaned)
    ) {
      return cleaned;
    }
  }

  // 4. Fallback to strongest uppercase multi-word line
  for (const line of lines) {
    const cleaned = sanitizeName(line);
    if (cleaned && cleaned === cleaned.toUpperCase() && isLikelyNameLine(cleaned)) {
      return cleaned;
    }
  }

  return "";
}

export function extractVisitorIdInfo(rawText: string): VisitorIdScanResult {
  const lines = rawText
    .split(/\r?\n/)
    .map(cleanOcrLine)
    .filter((line) => line.length >= 2);
  const candidates = [...new Set(lines.filter((line) => line.length <= 80 && /[A-Za-z]/.test(line)))].slice(0, 60);
  const fullText = lines.join("\n");
  const idType = extractIdType(fullText);
  const idNumber = extractIdNumber(lines, fullText);
  const fullName = extractFullName(lines);
  const summary = [idType, idNumber].filter(Boolean).join(" · ");

  return {
    rawText: rawText.trim().slice(0, 3000),
    fullName,
    idType,
    idNumber,
    summary,
    candidates,
  };
}

export function formatCaptureTimestamp(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export async function createVisitorFaceScanner() {
  const { FaceLandmarker, FilesetResolver } =
    await import("@mediapipe/tasks-vision");
  const vision = await FilesetResolver.forVisionTasks("/vendor/vision");
  const detector = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: "/vendor/vision/face_landmarker.task",
      delegate: "CPU",
    },
    runningMode: "VIDEO",
    numFaces: 2,
    outputFaceBlendshapes: true,
    minFaceDetectionConfidence: 0.6,
    minFacePresenceConfidence: 0.6,
    minTrackingConfidence: 0.6,
  });
  return {
    detect(video: HTMLVideoElement): FaceObservation {
      const result = detector.detectForVideo(video, performance.now());
      const landmarks = result.faceLandmarks[0];
      if (!landmarks)
        return {
          faces: 0,
          width: 0,
          height: 0,
          centerX: 0,
          centerY: 0,
          yaw: 0,
          blink: 0,
        };
      const xs = landmarks.map((p) => p.x),
        ys = landmarks.map((p) => p.y);
      const minX = Math.min(...xs),
        maxX = Math.max(...xs),
        minY = Math.min(...ys),
        maxY = Math.max(...ys);
      const eyeA = landmarks[33],
        eyeB = landmarks[263],
        nose = landmarks[1];
      const scores = result.faceBlendshapes[0]?.categories ?? [];
      const score = (name: string) =>
        scores.find((item) => item.categoryName === name)?.score ?? 0;
      return {
        faces: result.faceLandmarks.length,
        width: maxX - minX,
        height: maxY - minY,
        centerX: (maxX + minX) / 2,
        centerY: (maxY + minY) / 2,
        yaw:
          (nose.x - (eyeA.x + eyeB.x) / 2) /
          Math.max(0.01, Math.abs(eyeB.x - eyeA.x)),
        blink: Math.min(score("eyeBlinkLeft"), score("eyeBlinkRight")),
      };
    },
    close: () => detector.close(),
  };
}

/** A new worker per scan is terminated even after an OCR failure; photos stay on-device. */
export async function scanVisitorId(image: Blob): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, {
    workerPath: "/vendor/ocr/worker.min.js",
    corePath: "/vendor/ocr",
    langPath: "/vendor/ocr",
    workerBlobURL: false,
  });
  try {
    const { data } = await worker.recognize(image, { rotateAuto: true });
    return data.text.trim().slice(0, 3000);
  } finally {
    await worker.terminate();
  }
}
