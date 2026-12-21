import { MAP_SCHEMA_VERSION } from '../domain/constants.js';

export function validateMapDefinition(map) {
  const errors = [];
  if (map?.schemaVersion !== MAP_SCHEMA_VERSION) errors.push('unsupported_map_schema');
  // V16.2 : 20 provinces des nations, plus au plus une province neutre (l'île mystérieuse, `neutral: true`, sans propriétaire).
  const neutral = (map?.provinces || []).filter(p => p.neutral === true && p.initialOwner == null);
  // V19 : plus les provinces des Terres sauvages (`wild: true`, sans propriétaire au départ : les Barbares), en nombre libre.
  // V22 : plus les provinces des Gardiens de l'île mystérieuse (`guardian: true`, sans propriétaire au départ).
  const wild = (map?.provinces || []).filter(p => (p.wild === true || p.guardian === true) && p.initialOwner == null && !p.neutral);
  // V20 : la mini-carte du tutoriel (`tutorial: true`) a 3 nations et moins de provinces ; le reste des règles s'applique.
  const tuto = map?.tutorial === true;
  // V22 : nombre de provinces par nation propre à la carte (`provincesPerNation`, 7 sur la super-carte ; 4 ailleurs).
  const perNation = Number(map?.provincesPerNation) || 4;
  if (!Array.isArray(map?.provinces) || (!tuto && map.provinces.length - neutral.length - wild.length !== 5 * perNation) || neutral.length > 1) errors.push(`expected_${5 * perNation}_provinces`);
  neutral.push(...wild);
  if (!Array.isArray(map?.nations) || (tuto ? map.nations.length < 2 : map.nations.length !== 5)) errors.push('expected_5_nations');
  const ids = new Set((map?.provinces || []).map(p => p.id));
  if (ids.size !== (map?.provinces || []).length) errors.push('province_ids_not_unique');
  const nationIds = new Set((map?.nations || []).map(n => n.id));
  for (const p of map?.provinces || []) {
    if (!nationIds.has(p.initialOwner) && !neutral.includes(p)) errors.push(`invalid_owner:${p.id}`);
    if (!p.geometry || p.geometry.type !== 'polygon' || p.geometry.points.length < 3) errors.push(`invalid_geometry:${p.id}`);
    if (!p.markerAnchor || !Number.isFinite(p.markerAnchor.x) || !Number.isFinite(p.markerAnchor.y)) errors.push(`invalid_marker_anchor:${p.id}`);
    for (const to of p.landConnections || []) if (!ids.has(to)) errors.push(`unknown_land_connection:${p.id}:${to}`);
    if (p.port && !p.coastal) errors.push(`inland_port:${p.id}`);
  }
  const owners = Object.fromEntries([...nationIds].map(id => [id, 0]));
  for (const p of map?.provinces || []) if (!neutral.includes(p)) owners[p.initialOwner]++;
  for (const [id, count] of Object.entries(owners)) if (tuto ? count < 1 : count !== perNation) errors.push(`expected_${perNation}_provinces:${id}:${count}`);
  for (const p of map?.provinces || []) for (const to of p.landConnections || []) {
    const reverse = map.provinces.find(x => x.id === to)?.landConnections || [];
    if (!reverse.includes(p.id)) errors.push(`asymmetric_land_connection:${p.id}:${to}`);
  }
  const seaIds = new Set((map?.seaZones || []).map(z => z.id));
  for (const z of map?.seaZones || []) for (const to of z.connections || []) if (!seaIds.has(to)) errors.push(`unknown_sea_connection:${z.id}:${to}`);
  for (const p of map?.provinces || []) if (p.port && !seaIds.has(p.port.seaZoneId)) errors.push(`unknown_port_sea_zone:${p.id}`);
  return { valid: errors.length === 0, errors };
}
