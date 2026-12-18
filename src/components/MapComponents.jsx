import React, { Component, Suspense, lazy } from 'react';

class MapErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className={`flex items-center justify-center rounded-[24px] border border-[#DFD5C5] bg-[#EDE5D8]/70 px-4 text-center text-xs font-semibold text-[#5C544D] ${this.props.heightClass || 'h-64'}`}
        >
          Map could not load right now. Please refresh or continue using the list.
        </div>
      );
    }
    return this.props.children;
  }
}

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
    <MapErrorBoundary heightClass="h-11">
      <Suspense fallback={<div className="h-11 rounded-[16px] border border-[#DFD5C5] bg-[#FAF7F1]" />}>
        <LazyMapPlaceSearchBar {...props} />
      </Suspense>
    </MapErrorBoundary>
  );
}

export function LocationPickerMap(props) {
  return (
    <MapErrorBoundary heightClass={props.heightClass || 'h-64'}>
      <Suspense fallback={<MapSkeleton heightClass={props.heightClass || 'h-64'} />}>
        <LazyLocationPickerMap {...props} />
      </Suspense>
    </MapErrorBoundary>
  );
}

export function HostelsOverviewMap(props) {
  return (
    <MapErrorBoundary heightClass={props.heightClass || 'h-72'}>
      <Suspense fallback={<MapSkeleton heightClass={props.heightClass || 'h-72'} />}>
        <LazyHostelsOverviewMap {...props} />
      </Suspense>
    </MapErrorBoundary>
  );
}
