

export interface SymMember {
  name: string;
  kind: 'field' | 'constant';
  vis?: Visibility;
  static?: boolean;
  type?: string;
  /** Declared nowhere; learned from an assignment (`self.x = ...`, `this.x = ...`). */
  inferred?: boolean;
  line: number;
}
