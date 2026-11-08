
export interface SymType {
  name: string;
  /** Index of the enclosing type for nested types (Java inner classes, Python nested classes). */
  outer?: number;
  kind: TypeKind;
  line: number;
  abstract?: boolean;
  /** `extends` (class bases, interface bases), as written. */
  bases: string[];
  /** `implements`, as written. */
  impls: string[];
  /** Decorator or annotation names (`dataclass`, `Protocol` markers), names only. */
  marks: string[];
  members: SymMember[];
  membersDropped: number;
}
