import { useEffect } from 'react'
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet'
import L from 'leaflet'
import type { MapPoint } from '../lib/types'

const KIND_COLOR: Record<string, string> = { origin: '#0f766e', destination: '#7c3aed', stopover: '#f59e0b' }

function Fit({ pts }: { pts: [number, number][] }) {
  const map = useMap()
  const key = `${pts.length}:${pts[0]}:${pts[pts.length - 1]}`
  useEffect(() => {
    if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [32, 32] })
    // refit only when the route changes, not on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key])
  return null
}

export default function RouteMap({ geometry, points }: { geometry: [number, number][]; points: MapPoint[] }) {
  const line = geometry.map(([lon, lat]) => [lat, lon] as [number, number])
  const all: [number, number][] = [...line, ...points.map((p) => [p.lat, p.lon] as [number, number])]
  const center: [number, number] = all[0] ?? [33.68, 73.05]
  return (
    <MapContainer center={center} zoom={7} scrollWheelZoom={false} className="h-full w-full">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {line.length > 1 && (
        <>
          <Polyline positions={line} pathOptions={{ color: '#ffffff', weight: 7, opacity: 0.9 }} />
          <Polyline positions={line} pathOptions={{ color: '#0f766e', weight: 4 }} />
        </>
      )}
      {points.map((p) => (
        <CircleMarker key={`${p.name}-${p.kind}`} center={[p.lat, p.lon]} radius={p.kind === 'stopover' ? 6 : 8}
          pathOptions={{ color: '#fff', weight: 2, fillColor: KIND_COLOR[p.kind] ?? '#334155', fillOpacity: 1 }}>
          <Tooltip direction="top" offset={[0, -6]} permanent={p.kind !== 'stopover'}>
            <span className="text-xs font-medium">{p.name}</span>
          </Tooltip>
        </CircleMarker>
      ))}
      <Fit pts={all} />
    </MapContainer>
  )
}
