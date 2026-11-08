package a;
import java.util.*;
public sealed interface Shape extends Comparable<Shape>, java.io.Serializable permits Circle, Sq {}
