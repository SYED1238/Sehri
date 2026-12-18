import React, { Suspense, lazy } from 'react';

const LazyLocationPickerMap = lazy(() =>
  import('./MapComponentsImpl').then((m) => ({ default: m.LocationPickerMap }))
);
const LazyHostelsOverviewMap = lazy(() =>
  import('./MapComponentsImpl').then((m) => ({ default: m.HostelsOverviewMap }))
);
const LazyMapPlaceSearchBar = lazy(() =>
  import('./MapComponentsImpl').then((m) => ({ default: m.MapPlaceSearchBar }))
);

function MapSkeleton({ heightClass = 'h-72', label = 'Loading map...' }) {
  return (
    <div
      className={`flex items-center justify-center rounded-[24px] border border-[#DFD5C5] bg-[#EDE5D8]/70 ${heightClass}`}
      aria-busy="true"
    >
      <div className="flex items-center gap-2 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-4 py-2 text-xs font-bold text-[#5C544D] shadow-sm">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#DFD5C5] border-t-[#E66B50]" />
        <span>{label}</span>
      </div>
    </div>
  );
}

export function MapPlaceSearchBar(props) {
  return (
    <Suspense fallback={<div className="h-11 rounded-[16px] border border-[#DFD5C5] bg-[#FAF7F1]" />}>
      <LazyMapPlaceSearchBar {...props} />
    </Suspense>
  );
}

export function LocationPickerMap(props) {
  return (
    <Suspense fallback={<MapSkeleton heightClass={props.heightClass || 'h-64'} />}>
      <LazyLocationPickerMap {...props} />
    </Suspense>
  );
}

export function HostelsOverviewMap(props) {
  return (
    <Suspense fallback={<MapSkeleton heightClass={props.heightClass || 'h-72'} />}>
      <LazyHostelsOverviewMap {...props} />
    </Suspense>
  );
}
