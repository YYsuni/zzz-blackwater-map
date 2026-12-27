import type { NavEdge, NavGraphDoc, NavNode, Vec3 } from "./types.js";

export interface RouteOptions {
  /** Unlocked feature IDs (e.g. power switches or keycards activated in current run). */
  unlockedFeatureIds?: Set<string>;
}

export interface RouteSegment {
  edgeId: string;
  kind: NavEdge["kind"];
  floorFrom: 1 | 2 | 3;
  floorTo: 1 | 2 | 3;
  sublayerFrom: string;
  sublayerTo: string;
  linkId: string | null;
  cost: number;
  costType: NavEdge["costType"];
  /**
   * Cross-floor elevators are explicitly decomposed into enter -> transfer -> exit
   * and MUST NOT be rendered as a cross-space straight line.
   */
  crossFloorStage?: "enter-transfer-exit";
  polyline: Vec3[];
}

export interface RouteResult {
  reachable: boolean;
  reason?: "same_node" | "node_not_found" | "blocked_by_gate" | "unreachable";
  missingGates: string[];
  totalCost: number;
  hasEstimatedCost: boolean;
  nodeIds: string[];
  segments: RouteSegment[];
}

/**
 * Dijkstra shortest-path solver over verified NavGraph edges.
 * - Unverified edges are strictly ignored.
 * - Gated edges (power switch / keycard) are disabled unless unlocked in `options.unlockedFeatureIds`.
 * - If unreachable with current gates, runs a second pass ignoring gates to explain WHICH gate blocked the path.
 */
export function findRoute(
  graph: NavGraphDoc,
  startNodeId: string,
  goalNodeId: string,
  options: RouteOptions = {}
): RouteResult {
  const nodeMap = new Map<string, NavNode>();
  for (const n of graph.nodes) nodeMap.set(n.id, n);

  if (!nodeMap.has(startNodeId) || !nodeMap.has(goalNodeId)) {
    return {
      reachable: false,
      reason: "node_not_found",
      missingGates: [],
      totalCost: Infinity,
      hasEstimatedCost: false,
      nodeIds: [],
      segments: [],
    };
  }

  if (startNodeId === goalNodeId) {
    return {
      reachable: true,
      reason: "same_node",
      missingGates: [],
      totalCost: 0,
      hasEstimatedCost: false,
      nodeIds: [startNodeId],
      segments: [],
    };
  }

  const unlocked = options.unlockedFeatureIds ?? new Set<string>();

  const runDijkstra = (ignoreGates: boolean) => {
    const adj = new Map<string, Array<{ to: string; edge: NavEdge; reversed: boolean }>>();
    for (const e of graph.edges) {
      if (!e.verified) continue;
      if (!ignoreGates && e.gate) {
        const req = e.gate.requiredFeatureId;
        if (!req || !unlocked.has(req)) continue;
      }
      if (!adj.has(e.from)) adj.set(e.from, []);
      adj.get(e.from)!.push({ to: e.to, edge: e, reversed: false });
      if (e.bidirectional) {
        if (!adj.has(e.to)) adj.set(e.to, []);
        adj.get(e.to)!.push({ to: e.from, edge: e, reversed: true });
      }
    }

    const dist = new Map<string, number>();
    const prev = new Map<string, { from: string; edge: NavEdge; reversed: boolean }>();
    const visited = new Set<string>();
    dist.set(startNodeId, 0);

    while (true) {
      let current: string | null = null;
      let best = Infinity;
      for (const [id, d] of dist.entries()) {
        if (!visited.has(id) && d < best) {
          best = d;
          current = id;
        }
      }
      if (current === null || current === goalNodeId) break;
      visited.add(current);

      const neighbors = adj.get(current) ?? [];
      for (const nb of neighbors) {
        if (visited.has(nb.to)) continue;
        const alt = best + Math.max(0, nb.edge.cost);
        if (alt < (dist.get(nb.to) ?? Infinity)) {
          dist.set(nb.to, alt);
          prev.set(nb.to, { from: current, edge: nb.edge, reversed: nb.reversed });
        }
      }
    }

    if (!dist.has(goalNodeId)) return null;

    const nodeIds: string[] = [];
    const steps: Array<{ from: string; to: string; edge: NavEdge; reversed: boolean }> = [];
    let cur: string | undefined = goalNodeId;
    while (cur) {
      nodeIds.push(cur);
      const p = prev.get(cur);
      if (!p) break;
      steps.push({ from: p.from, to: cur, edge: p.edge, reversed: p.reversed });
      cur = p.from;
    }
    nodeIds.reverse();
    steps.reverse();
    return { totalCost: dist.get(goalNodeId)!, nodeIds, steps };
  };

  const strictRes = runDijkstra(false);
  if (strictRes) {
    const segments: RouteSegment[] = strictRes.steps.map((st) => {
      const nFrom = nodeMap.get(st.from)!;
      const nTo = nodeMap.get(st.to)!;
      const poly = st.reversed ? [...st.edge.polyline].reverse() : st.edge.polyline;
      return {
        edgeId: st.edge.id,
        kind: st.edge.kind,
        floorFrom: nFrom.floor,
        floorTo: nTo.floor,
        sublayerFrom: nFrom.sublayerId,
        sublayerTo: nTo.sublayerId,
        linkId: st.edge.linkId,
        cost: st.edge.cost,
        costType: st.edge.costType,
        crossFloorStage: st.edge.kind === "cross_floor_elevator" ? "enter-transfer-exit" : undefined,
        polyline: poly,
      };
    });
    return {
      reachable: true,
      missingGates: [],
      totalCost: Math.round(strictRes.totalCost * 100) / 100,
      hasEstimatedCost: segments.some((s) => s.costType === "estimated"),
      nodeIds: strictRes.nodeIds,
      segments,
    };
  }

  // Diagnostic pass: check if a gate blocked an otherwise valid path
  const relaxedRes = runDijkstra(true);
  if (relaxedRes) {
    const missing = new Set<string>();
    for (const st of relaxedRes.steps) {
      if (st.edge.gate) {
        const req = st.edge.gate.requiredFeatureId;
        if (!req || !unlocked.has(req)) {
          missing.add(st.edge.gate.label);
        }
      }
    }
    if (missing.size > 0) {
      return {
        reachable: false,
        reason: "blocked_by_gate",
        missingGates: [...missing],
        totalCost: Infinity,
        hasEstimatedCost: true,
        nodeIds: [],
        segments: [],
      };
    }
  }

  return {
    reachable: false,
    reason: "unreachable",
    missingGates: [],
    totalCost: Infinity,
    hasEstimatedCost: false,
    nodeIds: [],
    segments: [],
  };
}
