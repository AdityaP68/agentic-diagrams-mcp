// Hand-derived ground truth for analyze_types (M7b). Every expectation below was derived by hand from the files
// written here, never from the tool.
export interface TypeGround {
  files: Record<string, string>;
  /** node id (prefix `type:` omitted) to kind. */
  nodes: Record<string, string>;
  /** `source>target:kind` (prefix `type:` omitted). */
  edges: string[];
  /** Edges that must carry unresolved: true. */
  unresolved: string[];
  /** Member attrs per node id (exact values; only field: and method: keys are compared). */
  members: Record<string, Record<string, string>>;
}

export const TS_TYPES: TypeGround = {
  files: {
    'src/shapes.ts': `export interface Shape { area(): number; name: string }
export interface Named extends Shape { label?: string }
export abstract class Base implements Shape {
  protected id: number = 0;
  name = 'x';
  abstract area(): number;
}
export class Circle extends Base {
  constructor(private center: Point, public radius: number) { super(); }
  area(): number { return 3; }
  static unit(): Circle { return new Circle(null as any, 1); }
}
export class Point { x: number; y: number; }
export enum Color { Red, Green = 2 }
export type Opts = { verbose: boolean; run(cb: string): void };
`,
    'src/ext.ts': `import { Component } from 'react';
import { Circle } from './shapes';
export class Widget extends Component implements Missing { shape: Circle | null = null; }
`,
  },
  nodes: {
    'src/shapes.ts#Shape': 'interface',
    'src/shapes.ts#Named': 'interface',
    'src/shapes.ts#Base': 'abstract',
    'src/shapes.ts#Circle': 'class',
    'src/shapes.ts#Point': 'class',
    'src/shapes.ts#Color': 'enum',
    'src/shapes.ts#Opts': 'interface',
    'src/ext.ts#Widget': 'class',
    'ext:react#Component': 'external',
    'unresolved:not-found:Missing': 'unresolved',
  },
  edges: [
    'src/shapes.ts#Named>src/shapes.ts#Shape:extends',
    'src/shapes.ts#Base>src/shapes.ts#Shape:implements',
    'src/shapes.ts#Circle>src/shapes.ts#Base:extends',
    'src/shapes.ts#Circle>src/shapes.ts#Point:association',
    'src/ext.ts#Widget>ext:react#Component:extends',
    'src/ext.ts#Widget>unresolved:not-found:Missing:implements',
    'src/ext.ts#Widget>src/shapes.ts#Circle:association',
  ].sort(),
  unresolved: [
    'src/ext.ts#Widget>ext:react#Component:extends',
    'src/ext.ts#Widget>unresolved:not-found:Missing:implements',
  ],
  members: {
    'src/shapes.ts#Shape': { 'field:+name': 'string', 'method:+area()': 'number' },
    'src/shapes.ts#Base': { 'field:#id': 'number', 'field:+name': '', 'method:+area()': 'number' },
    'src/shapes.ts#Circle': {
      'field:-center': 'Point',
      'field:+radius': 'number',
      'method:+constructor(center: Point, radius: number)': '',
      'method:+area()': 'number',
      'method:+unit()': 'Circle',
    },
    'src/shapes.ts#Point': { 'field:+x': 'number', 'field:+y': 'number' },
    'src/shapes.ts#Color': { 'field:+Red': '', 'field:+Green': '' },
    'src/shapes.ts#Opts': { 'field:+verbose': 'boolean', 'method:+run(cb: string)': 'void' },
    'src/ext.ts#Widget': { 'field:+shape': 'Circle | null' },
  },
};

export const PY_TYPES: TypeGround = {
  files: {
    'app/__init__.py': '',
    'app/models.py': `from dataclasses import dataclass
from enum import Enum
from typing import Optional, Protocol

class Greeter(Protocol):
    def greet(self) -> str: ...

class Base:
    kind: str = "b"

    def __init__(self, owner: "Owner"):
        self.owner = owner
        self._secret = 1

@dataclass
class Owner(Base, Greeter):
    name: str
    friend: Optional["Owner"] = None

    def greet(self) -> str:
        return self.name

class Color(Enum):
    RED = 1
`,
  },
  nodes: {
    'app/models.py#Greeter': 'interface',
    'app/models.py#Base': 'class',
    'app/models.py#Owner': 'class',
    'app/models.py#Color': 'enum',
    'ext:typing#Protocol': 'external',
    'ext:enum#Enum': 'external',
  },
  edges: [
    'app/models.py#Greeter>ext:typing#Protocol:extends',
    'app/models.py#Owner>app/models.py#Base:extends',
    'app/models.py#Owner>app/models.py#Greeter:extends',
    'app/models.py#Base>app/models.py#Owner:association',
    'app/models.py#Color>ext:enum#Enum:extends',
  ].sort(),
  unresolved: [
    'app/models.py#Greeter>ext:typing#Protocol:extends',
    'app/models.py#Color>ext:enum#Enum:extends',
  ],
  members: {
    'app/models.py#Greeter': { 'method:+greet()': 'str' },
    'app/models.py#Base': {
      'field:+kind': 'str',
      'field:+owner': 'Owner',
      'field:#_secret': '',
      'method:+__init__(owner: Owner)': '',
    },
    'app/models.py#Owner': {
      'field:+name': 'str',
      'field:+friend': 'Optional[Owner]',
      'method:+greet()': 'str',
    },
    'app/models.py#Color': { 'field:+RED': '' },
  },
};

export const JAVA_TYPES: TypeGround = {
  files: {
    'j/p/Shape.java': `package p;
public interface Shape { double area(); }
`,
    'j/p/Point.java': `package p;
public class Point { int x; }
`,
    'j/p/Circle.java': `package p;
import java.io.Serializable;
public class Circle implements Shape, Serializable {
  private final Point c;
  protected static int count = 0;
  public Circle(Point c) { this.c = c; }
  public double area() { return 1.0; }
  enum Mode { A, B }
  record Pair(int a, Point b) { }
}
`,
  },
  nodes: {
    'j/p/Shape.java#Shape': 'interface',
    'j/p/Point.java#Point': 'class',
    'j/p/Circle.java#Circle': 'class',
    'j/p/Circle.java#Circle.Mode': 'enum',
    'j/p/Circle.java#Circle.Pair': 'class',
    'ext:jdk#Serializable': 'external',
  },
  edges: [
    'j/p/Circle.java#Circle>j/p/Shape.java#Shape:implements',
    'j/p/Circle.java#Circle>ext:jdk#Serializable:implements',
    'j/p/Circle.java#Circle>j/p/Point.java#Point:association',
    'j/p/Circle.java#Circle.Pair>j/p/Point.java#Point:association',
  ].sort(),
  unresolved: ['j/p/Circle.java#Circle>ext:jdk#Serializable:implements'],
  members: {
    'j/p/Shape.java#Shape': { 'method:+area()': 'double' },
    'j/p/Point.java#Point': { 'field:~x': 'int' },
    'j/p/Circle.java#Circle': {
      'field:-c': 'Point',
      'field:#count': 'int',
      'method:+Circle(c: Point)': '',
      'method:+area()': 'double',
    },
    'j/p/Circle.java#Circle.Mode': { 'field:+A': '', 'field:+B': '' },
    'j/p/Circle.java#Circle.Pair': { 'field:-a': 'int', 'field:-b': 'Point' },
  },
};
