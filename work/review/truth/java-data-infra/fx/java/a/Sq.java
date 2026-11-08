package a;
public final class Sq extends b.Base<String> implements Shape {
  private Color color; private Map<String, Sq[]> byName; private Optional<Circle> maybe;
  enum Color implements Runnable { RED, GREEN; public void run(){} }
  class Inner { Sq outerRef; }
  public int compareTo(Shape o){return 0;}
}
