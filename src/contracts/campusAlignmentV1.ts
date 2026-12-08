/** Public-safe calibration only. Geometry and private authoring data live elsewhere. */
export interface CampusAlignmentV1 {
  version: 1;
  canvasW: number;
  canvasH: number;
  georef: {
    /** Geographic location of the canvas centre. */
    anchor: { lat: number; lng: number };
    metersPerUnit: number;
    /** Clockwise rotation from true north, normalized into [0, 360). */
    bearingDeg: number;
  };
}

export interface CanvasPoint { x: number; y: number }
export interface GeographicPoint { lat: number; lng: number }
