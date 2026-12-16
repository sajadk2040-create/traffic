export interface SavedLayerView {
  id: string;
  name: string;
  isBuiltin?: boolean;
  /** Map of layerId -> { visible, opacity } */
  layers: Record<string, { visible: boolean; opacity: number }>;
  showComplianceLayer?: boolean;
}

const STORAGE_KEY = 'shiraz_saved_layer_views_v1';

export const BUILTIN_LAYER_VIEWS: SavedLayerView[] = [
  {
    id: 'builtin_tis',
    name: 'مطالعه TIS مجتمع',
    isBuiltin: true,
    showComplianceLayer: false,
    layers: {
      lay_blackspots: { visible: true, opacity: 1 },
      lay_live_traffic: { visible: true, opacity: 0.9 },
      lay_active_mobility: { visible: true, opacity: 0.95 },
    },
  },
  {
    id: 'builtin_freight_night',
    name: 'بازرسی بار شبانه',
    isBuiltin: true,
    showComplianceLayer: true,
    layers: {
      lay_cameras: { visible: true, opacity: 1 },
      lay_signs: { visible: true, opacity: 0.95 },
      lay_bus_lanes: { visible: false, opacity: 0.6 },
    },
  },
  {
    id: 'builtin_school_safety',
    name: 'ایمنی مدارس',
    isBuiltin: true,
    showComplianceLayer: false,
    layers: {
      lay_speed_bumps: { visible: true, opacity: 1 },
      lay_markings_safety: { visible: true, opacity: 1 },
      lay_blackspots: { visible: true, opacity: 1 },
      lay_signs: { visible: true, opacity: 1 },
      lay_active_mobility: { visible: true, opacity: 1 },
    },
  },
];

export function loadSavedLayerViews(): SavedLayerView[] {
  if (typeof window === 'undefined') return BUILTIN_LAYER_VIEWS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return BUILTIN_LAYER_VIEWS;
    const parsed = JSON.parse(raw) as SavedLayerView[];
    if (!Array.isArray(parsed)) return BUILTIN_LAYER_VIEWS;
    return [...BUILTIN_LAYER_VIEWS, ...parsed.filter((v) => !v.isBuiltin)];
  } catch {
    return BUILTIN_LAYER_VIEWS;
  }
}

export function saveCustomLayerView(view: SavedLayerView): SavedLayerView[] {
  const customOnly = loadSavedLayerViews().filter((v) => !v.isBuiltin && v.id !== view.id);
  const nextCustom = [view, ...customOnly].slice(0, 12);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextCustom));
    } catch {
      // Ignore quota errors
    }
  }
  return [...BUILTIN_LAYER_VIEWS, ...nextCustom];
}

export function deleteCustomLayerView(id: string): SavedLayerView[] {
  const nextCustom = loadSavedLayerViews().filter((v) => !v.isBuiltin && v.id !== id);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextCustom));
    } catch {
      // Ignore
    }
  }
  return [...BUILTIN_LAYER_VIEWS, ...nextCustom];
}
