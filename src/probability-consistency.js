const HORIZONS = [5, 10, 20];
const THRESHOLDS = [5, 10];

function validProbability(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

export function inspectHorizonProbabilities(data) {
  const probabilities = data?.horizon_probabilities;
  if (!probabilities || typeof probabilities !== 'object') return data;

  const output = { ...probabilities };
  const comparable = [];
  for (const threshold of THRESHOLDS) {
    const group = `dd_${threshold}pct`;
    if (!probabilities[group] || typeof probabilities[group] !== 'object') continue;
    output[group] = { ...probabilities[group] };
    for (const horizon of HORIZONS) {
      const key = `${horizon}d`;
      const source = probabilities[group][key];
      if (!source || typeof source !== 'object') continue;
      const cell = { ...source };
      // Old display payloads stored the pre-adjustment, calibrated model value here.
      if (source.monotone_adjusted === true) {
        cell.prob = validProbability(source.prob_model_raw) ? source.prob_model_raw : null;
      }
      delete cell.monotone_adjusted;
      delete cell.prob_model_raw;
      delete cell.display_prob;
      delete cell.calibration_weight;
      const available = (cell.status === 'ok' || cell.status === undefined) && validProbability(cell.prob);
      cell.prob = available ? cell.prob : null;
      cell.consistency_status = available ? 'consistent' : 'unavailable';
      output[group][key] = cell;
      if (available) comparable.push({ group, key, horizon, threshold, cell });
    }
  }

  const conflicts = [];
  for (const narrower of comparable) {
    for (const broader of comparable) {
      // With one forecast origin and loss definition, all narrower outcomes are included in broader ones.
      if (narrower === broader || narrower.horizon > broader.horizon || narrower.threshold < broader.threshold) continue;
      if (narrower.cell.prob <= broader.cell.prob) continue;
      narrower.cell.consistency_status = 'conflict';
      broader.cell.consistency_status = 'conflict';
      conflicts.push({
        narrower: { group: narrower.group, period: narrower.key },
        broader: { group: broader.group, period: broader.key },
      });
    }
  }

  const hasConflicts = conflicts.length > 0;
  return {
    ...data,
    horizon_probabilities: output,
    probability_consistency: {
      has_conflicts: hasConflicts,
      conflicts,
      note: hasConflicts
        ? '部分回檔機率估計互相矛盾，受影響的格子保留各模型估計供參考。'
        : '已核對可比較的回檔機率。',
    },
  };
}

export function prepareHorizonProbabilities(data) {
  const output = inspectHorizonProbabilities(data);
  if (!output?.probability_consistency) return output;
  const cells = THRESHOLDS.flatMap(threshold => HORIZONS.map(horizon => ({
    threshold, horizon, cell: output.horizon_probabilities[`dd_${threshold}pct`]?.[`${horizon}d`],
  }))).filter(({cell}) => validProbability(cell?.prob));
  const weights = cells.map(({cell}) => {
    const p = cell.positive_samples;
    const n = cell.negative_samples;
    if (!Number.isFinite(p) || p <= 0) return null;
    return Number.isFinite(n) ? (n > 0 ? 4 * p * n / (p + n) : null) : 4 * p;
  });
  const known = weights.filter(weight => weight !== null).sort((a, b) => a - b);
  const fallback = known[Math.floor((known.length - 1) / 4)] ?? 1;
  cells.forEach(({cell}, i) => { cell.calibration_weight = weights[i] ?? fallback; });
  if (!output.probability_consistency.has_conflicts) return output;

  const constraints = cells.flatMap((a, i) => cells.flatMap((b, j) =>
    i !== j && a.threshold >= b.threshold && a.horizon <= b.horizon ? [[i, j]] : []));
  const groups = [];
  let bestError = Infinity;
  let bestFit;
  // At most six cells (203 partitions). At the optimum, tied cells take
  // their weighted mean. Reject partitions that violate either ordering.
  function fitPartition(index) {
    if (index < cells.length) {
      for (const group of groups.slice()) {
        group.push(index);
        fitPartition(index + 1);
        group.pop();
      }
      groups.push([index]);
      fitPartition(index + 1);
      groups.pop();
      return;
    }
    const fit = Array(cells.length);
    for (const group of groups) {
      let sum = 0;
      let weight = 0;
      for (const i of group) {
        const cell = cells[i].cell;
        sum += cell.prob * cell.calibration_weight;
        weight += cell.calibration_weight;
      }
      const mean = group.length === 1 ? cells[group[0]].cell.prob : sum / weight;
      for (const i of group) fit[i] = mean;
    }
    if (constraints.some(([i, j]) => fit[i] > fit[j])) return;
    const error = cells.reduce((sum, {cell}, i) =>
      sum + cell.calibration_weight * (fit[i] - cell.prob) ** 2, 0);
    if (error < bestError) {
      bestError = error;
      bestFit = fit;
    }
  }
  fitPartition(0);
  cells.forEach(({cell}, i) => {
    if (Math.abs(bestFit[i] - cell.prob) > 1e-12) cell.display_prob = bestFit[i];
  });
  output.probability_consistency.note = '同時按預測期間與跌幅門檻做樣本數加權校正。';
  return output;
}
