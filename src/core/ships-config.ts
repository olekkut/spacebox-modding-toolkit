// Pure Spacebox 0.1.6 ShipPhysicsSettings (ships.json) parser, defaults catalog, validator, and serializer.
// R3-pure: zero DOM and zero Three.js imports.

export interface ShipPhysicsSettings {
  MaxSpeed: number;
  MaxAngularSpeed: number;
  LinearDamping: number;
  AngularDamping: number;
  AngularDrag: number;
  LinearSnap: number;
  AngularSnap: number;
  MaxStep: number;
  BoardDistance: number;
  LeaveDistance: number;
  CollisionBounce: number;
  FuelPerThrust: number;
  FuelPerTorque: number;
}

export type ShipPhysicsFieldKey = keyof ShipPhysicsSettings;

export type ShipPhysicsGroup =
  | 'Translation & Velocity'
  | 'Rotation & Angular Dynamics'
  | 'Collision, Stepping & Boarding'
  | 'Propulsion Fuel Economy';

export interface ShipPhysicsFieldMeta {
  key: ShipPhysicsFieldKey;
  label: string;
  group: ShipPhysicsGroup;
  defaultValue: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export const DEFAULT_SHIP_PHYSICS: Readonly<ShipPhysicsSettings> = {
  MaxSpeed: 40,
  MaxAngularSpeed: 1.5,
  LinearDamping: 0.25,
  AngularDamping: 0.03,
  AngularDrag: 0.3,
  LinearSnap: 0.025,
  AngularSnap: 0.003,
  MaxStep: 0.05,
  BoardDistance: 2.5,
  LeaveDistance: 5,
  CollisionBounce: 0.2,
  FuelPerThrust: 0.0058,
  FuelPerTorque: 0.0003,
};

export const SHIP_PHYSICS_FIELDS: readonly ShipPhysicsFieldMeta[] = [
  {
    key: 'MaxSpeed',
    label: 'Max Speed',
    group: 'Translation & Velocity',
    defaultValue: 40,
    min: 0.1,
    max: 500,
    step: 0.5,
    unit: 'm/s',
  },
  {
    key: 'LinearDamping',
    label: 'Linear Damping',
    group: 'Translation & Velocity',
    defaultValue: 0.25,
    min: 0,
    max: 10,
    step: 0.01,
  },
  {
    key: 'LinearSnap',
    label: 'Linear Stop Snap',
    group: 'Translation & Velocity',
    defaultValue: 0.025,
    min: 0,
    max: 5,
    step: 0.005,
    unit: 'm/s',
  },
  {
    key: 'MaxAngularSpeed',
    label: 'Max Angular Speed',
    group: 'Rotation & Angular Dynamics',
    defaultValue: 1.5,
    min: 0.05,
    max: 25,
    step: 0.05,
    unit: 'rad/s',
  },
  {
    key: 'AngularDamping',
    label: 'Angular Damping',
    group: 'Rotation & Angular Dynamics',
    defaultValue: 0.03,
    min: 0,
    max: 10,
    step: 0.005,
  },
  {
    key: 'AngularDrag',
    label: 'Angular Drag',
    group: 'Rotation & Angular Dynamics',
    defaultValue: 0.3,
    min: 0,
    max: 10,
    step: 0.01,
  },
  {
    key: 'AngularSnap',
    label: 'Angular Stop Snap',
    group: 'Rotation & Angular Dynamics',
    defaultValue: 0.003,
    min: 0,
    max: 2,
    step: 0.001,
    unit: 'rad/s',
  },
  {
    key: 'MaxStep',
    label: 'Max Physics Substep',
    group: 'Collision, Stepping & Boarding',
    defaultValue: 0.05,
    min: 0.005,
    max: 0.5,
    step: 0.005,
    unit: 's',
  },
  {
    key: 'CollisionBounce',
    label: 'Collision Bounce',
    group: 'Collision, Stepping & Boarding',
    defaultValue: 0.2,
    min: 0,
    max: 1,
    step: 0.05,
  },
  {
    key: 'BoardDistance',
    label: 'Board Distance',
    group: 'Collision, Stepping & Boarding',
    defaultValue: 2.5,
    min: 0.25,
    max: 32,
    step: 0.25,
    unit: 'm',
  },
  {
    key: 'LeaveDistance',
    label: 'Leave Distance',
    group: 'Collision, Stepping & Boarding',
    defaultValue: 5,
    min: 0.5,
    max: 64,
    step: 0.25,
    unit: 'm',
  },
  {
    key: 'FuelPerThrust',
    label: 'Fuel Per Thrust',
    group: 'Propulsion Fuel Economy',
    defaultValue: 0.0058,
    min: 0,
    max: 5,
    step: 0.0001,
  },
  {
    key: 'FuelPerTorque',
    label: 'Fuel Per Torque',
    group: 'Propulsion Fuel Economy',
    defaultValue: 0.0003,
    min: 0,
    max: 5,
    step: 0.0001,
  },
];

export const SHIP_PHYSICS_KNOWN_KEYS: readonly ShipPhysicsFieldKey[] = SHIP_PHYSICS_FIELDS.map(
  (f) => f.key,
);

export function createDefaultShipPhysics(): ShipPhysicsSettings & Record<string, unknown> {
  return { ...DEFAULT_SHIP_PHYSICS };
}

export function parseShipPhysicsJson(
  raw: unknown,
): ShipPhysicsSettings & Record<string, unknown> {
  const base: Record<string, unknown> =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? { ...(raw as Record<string, unknown>) }
      : {};

  for (const field of SHIP_PHYSICS_FIELDS) {
    const val = Number(base[field.key]);
    base[field.key] = Number.isFinite(val) ? val : field.defaultValue;
  }

  return base as ShipPhysicsSettings & Record<string, unknown>;
}

export function serializeShipPhysicsJson(
  record: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of SHIP_PHYSICS_FIELDS) {
    if (field.key in record && typeof record[field.key] === 'number' && Number.isFinite(record[field.key])) {
      out[field.key] = record[field.key];
    } else {
      out[field.key] = field.defaultValue;
    }
  }
  for (const [k, v] of Object.entries(record)) {
    if (!(k in out) && v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function validateShipPhysics(record: Record<string, unknown>): string[] {
  const issues: string[] = [];
  const num = (k: ShipPhysicsFieldKey): number => {
    const v = Number(record[k]);
    return Number.isFinite(v) ? v : DEFAULT_SHIP_PHYSICS[k];
  };

  if (num('MaxSpeed') <= 0) issues.push('MaxSpeed must be greater than 0.');
  if (num('MaxAngularSpeed') <= 0) issues.push('MaxAngularSpeed must be greater than 0.');
  if (num('MaxStep') <= 0 || num('MaxStep') > 1) {
    issues.push('MaxStep should stay between 0.001 and 1.0 seconds for stable integration.');
  }
  if (num('LinearDamping') < 0 || num('AngularDamping') < 0 || num('AngularDrag') < 0) {
    issues.push('Damping and drag coefficients cannot be negative.');
  }
  if (num('CollisionBounce') < 0 || num('CollisionBounce') > 1) {
    issues.push('CollisionBounce must be between 0.0 and 1.0.');
  }
  if (num('FuelPerThrust') < 0 || num('FuelPerTorque') < 0) {
    issues.push('Fuel consumption rates cannot be negative.');
  }
  if (num('LeaveDistance') < num('BoardDistance')) {
    issues.push('LeaveDistance is smaller than BoardDistance (pilots may immediately disembark).');
  }
  return issues;
}
