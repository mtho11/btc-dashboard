import { useEffect, useRef, useState, useCallback } from 'react'
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type CandlestickData,
  type LineData,
  type Time,
} from 'lightweight-charts'
import type { OhlcPoint, LinePoint, CrossPoint } from '../lib/indicators'
import type { Range } from './RangeSelector'
import Legend from './Legend'

const MA_COLORS = {
  ma50: '#f59e0b',
  ma200d: '#3b82f6',
  ma200w: '#a855f7',
}

function rangeToSeconds(range: Range): number {
  const DAY = 86400
  switch (range) {
    case '1M': return 30 * DAY
    case '3M': return 90 * DAY
    case '6M': return 180 * DAY
    case '1Y': return 365 * DAY
    case '2Y': return 730 * DAY
    case '5Y': return 1825 * DAY
  }
}

interface ChartProps {
  data: OhlcPoint[]
  ma50: LinePoint[]
  ma200d: LinePoint[]
  ma200w: LinePoint[]
  deathCrosses: CrossPoint[]
  goldenCrosses: CrossPoint[]
  priceBuys: CrossPoint[]
  priceSells: CrossPoint[]
  m2: LinePoint[]
  symbol: string
  range: Range
  dark: boolean
}

export default function Chart({ data, ma50, ma200d, ma200w, deathCrosses, goldenCrosses, priceBuys, priceSells, m2, symbol, range, dark }: ChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const ma50Ref = useRef<ISeriesApi<'Line'> | null>(null)
  const ma200dRef = useRef<ISeriesApi<'Line'> | null>(null)
  const ma200wRef = useRef<ISeriesApi<'Line'> | null>(null)
  const m2Ref = useRef<ISeriesApi<'Line'> | null>(null)
  const regimeRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const m2LastRef = useRef<{ time: number; value: number } | null>(null)
  const m2LabelRef = useRef<HTMLDivElement | null>(null)
  const periodHighLineRef = useRef<IPriceLine | null>(null)
  const periodLowLineRef = useRef<IPriceLine | null>(null)

  const [legendValues, setLegendValues] = useState<{
    price?: number; ma50?: number; ma200d?: number; ma200w?: number; m2?: number
  }>({})

  // Reposition all cross arrow overlays and M2 label using chart coordinate APIs
  const updateArrows = useCallback(() => {
    if (!chartRef.current || !ma50Ref.current || !overlayRef.current) return
    const ts = chartRef.current.timeScale()
    // timeToCoordinate returns x relative to the chart pane (after left price scale)
    const leftOffset = (() => { try { return chartRef.current!.priceScale('left').width() } catch { return 0 } })()

    // Reposition M2 label at the last M2 data point
    if (m2LabelRef.current && m2LastRef.current && m2Ref.current) {
      const { time, value } = m2LastRef.current
      const x = ts.timeToCoordinate(time as Time)
      const y = m2Ref.current.priceToCoordinate(value)
      if (x !== null && y !== null) {
        m2LabelRef.current.style.display = 'block'
        m2LabelRef.current.style.left = `${x + leftOffset + 4}px`
        m2LabelRef.current.style.top = `${y - 8}px`
      } else {
        m2LabelRef.current.style.display = 'none'
      }
    }

    const hasAnyCrosses = deathCrosses.length > 0 || goldenCrosses.length > 0 || priceBuys.length > 0 || priceSells.length > 0
    if (!hasAnyCrosses) return

    const position = (time: Time, price: number) => {
      const x = ts.timeToCoordinate(time)
      const y = ma50Ref.current!.priceToCoordinate(price)
      return { x, y, ok: x !== null && y !== null }
    }

    overlayRef.current.querySelectorAll<HTMLElement>('[data-marker]').forEach((el) => {
      const { x, y, ok } = position(Number(el.dataset.marker) as Time, Number(el.dataset.price))
      if (!ok) { el.style.display = 'none'; return }
      el.style.display = 'block'
      el.style.left = `${x! + leftOffset - 8}px`
      el.style.top = el.dataset.dir === 'golden' ? `${y! - 2}px` : `${y! - 14}px`
    })

    overlayRef.current.querySelectorAll<HTMLElement>('[data-line]').forEach((el) => {
      const { x, y, ok } = position(Number(el.dataset.line) as Time, Number(el.dataset.price))
      if (!ok) { el.style.display = 'none'; return }
      el.style.display = 'block'
      el.style.left = `${x! + leftOffset}px`
      el.style.top = `${y!}px`
    })

    // Price/50D MA crossover arrows, anchored at the moving average.
    overlayRef.current.querySelectorAll<HTMLElement>('[data-price-arrow]').forEach((el) => {
      const { x, y, ok } = position(Number(el.dataset.priceArrow) as Time, Number(el.dataset.price))
      if (!ok) { el.style.display = 'none'; return }
      el.style.display = 'block'
      el.style.left = `${x! + leftOffset - 7}px`
      el.style.top = el.dataset.dir === 'price-up' ? `${y! - 1}px` : `${y! - 13}px`
    })
  }, [deathCrosses, goldenCrosses, priceBuys, priceSells])

  // Init chart once
  useEffect(() => {
    if (!containerRef.current) return

    const chart = createChart(containerRef.current, {
      layout: {
        background: { color: 'transparent' },
        textColor: dark ? '#94a3b8' : '#64748b',
      },
      grid: {
        vertLines: { color: dark ? '#1e2130' : '#f1f5f9' },
        horzLines: { color: dark ? '#1e2130' : '#f1f5f9' },
      },
      crosshair: { mode: 1 },
      leftPriceScale: {
        visible: false,
        borderColor: dark ? '#2d3148' : '#e2e8f0',
        scaleMargins: { top: 0.1, bottom: 0.1 },
      },
      rightPriceScale: {
        // BTC/ETH/SOL candles and all moving averages always use this scale.
        visible: true,
        borderColor: dark ? '#2d3148' : '#e2e8f0',
      },
      timeScale: {
        borderColor: dark ? '#2d3148' : '#e2e8f0',
        timeVisible: true,
      },
      handleScroll: true,
      handleScale: true,
    })

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#22c55e',
      downColor: '#ef4444',
      borderUpColor: '#22c55e',
      borderDownColor: '#ef4444',
      wickUpColor: '#22c55e',
      wickDownColor: '#ef4444',
      priceScaleId: 'right',
    })

    const ma50Series = chart.addSeries(LineSeries, {
      color: MA_COLORS.ma50,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceScaleId: 'right',
    })

    const ma200dSeries = chart.addSeries(LineSeries, {
      color: MA_COLORS.ma200d,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceScaleId: 'right',
    })

    const ma200wSeries = chart.addSeries(LineSeries, {
      color: MA_COLORS.ma200w,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceScaleId: 'right',
    })

    const m2Series = chart.addSeries(LineSeries, {
      color: 'rgba(236, 72, 153, 0.35)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceScaleId: 'left',
    })

    // Light band along the bottom of the chart: green while the close is above the 50D MA, red while below.
    const regimeSeries = chart.addSeries(HistogramSeries, {
      priceLineVisible: false,
      lastValueVisible: false,
      priceScaleId: 'regime',
      autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 1 } }),
    })
    chart.priceScale('regime').applyOptions({ scaleMargins: { top: 0.94, bottom: 0 }, visible: false })

    chartRef.current = chart
    regimeRef.current = regimeSeries
    candleRef.current = candleSeries
    ma50Ref.current = ma50Series
    ma200dRef.current = ma200dSeries
    ma200wRef.current = ma200wSeries
    m2Ref.current = m2Series

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setLegendValues({})
        return
      }
      const getLine = (s: ISeriesApi<'Line'>) =>
        (param.seriesData.get(s) as LineData | undefined)?.value
      const candleData = param.seriesData.get(candleSeries) as CandlestickData | undefined
      setLegendValues({
        price: candleData?.close,
        ma50: getLine(ma50Series),
        ma200d: getLine(ma200dSeries),
        ma200w: getLine(ma200wSeries),
        m2: getLine(m2Series),
      })
    })

    // Reposition arrows whenever the visible range changes
    chart.timeScale().subscribeVisibleTimeRangeChange(() => updateArrows())

    const ro = new ResizeObserver(() => {
      if (containerRef.current) {
        chart.resize(containerRef.current.clientWidth, containerRef.current.clientHeight)
        updateArrows()
      }
    })
    if (containerRef.current.parentElement) {
      ro.observe(containerRef.current.parentElement)
    }

    return () => {
      ro.disconnect()
      chart.remove()
      chartRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Update theme colors
  useEffect(() => {
    if (!chartRef.current) return
    chartRef.current.applyOptions({
      layout: { textColor: dark ? '#94a3b8' : '#64748b' },
      grid: {
        vertLines: { color: dark ? '#1e2130' : '#f1f5f9' },
        horzLines: { color: dark ? '#1e2130' : '#f1f5f9' },
      },
      leftPriceScale: { borderColor: dark ? '#2d3148' : '#e2e8f0' },
      rightPriceScale: { borderColor: dark ? '#2d3148' : '#e2e8f0' },
      timeScale: { borderColor: dark ? '#2d3148' : '#e2e8f0' },
    })
  }, [dark])

  // M2 money supply overlay
  useEffect(() => {
    if (!m2Ref.current || !chartRef.current) return
    m2Ref.current.setData(m2.map((d) => ({ time: d.time as Time, value: d.value })))
    chartRef.current.applyOptions({ leftPriceScale: { visible: m2.length > 0 } })
    m2LastRef.current = m2.length > 0 ? m2[m2.length - 1] : null
    setTimeout(updateArrows, 50)
  }, [m2, updateArrows])

  // Update series data and immediately apply range to beat lwc's async auto-fit
  useEffect(() => {
    if (!candleRef.current || !ma50Ref.current || !ma200dRef.current || !ma200wRef.current) return
    if (data.length === 0) return
    candleRef.current.setData(
      data.map((d) => ({ time: d.time as Time, open: d.open, high: d.high, low: d.low, close: d.close }))
    )
    ma50Ref.current.setData(ma50.map((d) => ({ time: d.time as Time, value: d.value })))
    ma200dRef.current.setData(ma200d.map((d) => ({ time: d.time as Time, value: d.value })))
    ma200wRef.current.setData(ma200w.map((d) => ({ time: d.time as Time, value: d.value })))
    if (regimeRef.current) {
      // Green while the close is at or above the 50D MA, red while below.
      const ma50ByTime = new Map(ma50.map((p) => [p.time, p.value]))
      regimeRef.current.setData(
        data.flatMap((p) => {
          const avg = ma50ByTime.get(p.time)
          if (avg === undefined) return []
          return [{ time: p.time as Time, value: 1, color: p.close >= avg ? 'rgba(34,197,94,0.22)' : 'rgba(239,68,68,0.22)' }]
        })
      )
    }
    // Apply range in a RAF so it runs after lwc's first render (which triggers auto-fit).
    // The chart time scale is null until the first render frame.
    const raf = requestAnimationFrame(() => {
      if (!chartRef.current) return
      const secs = rangeToSeconds(range)
      const last = data[data.length - 1].time
      if (secs === Infinity) {
        chartRef.current.timeScale().fitContent()
      } else {
        chartRef.current.timeScale().setVisibleRange({ from: (last - secs) as Time, to: last as Time })
      }
      setTimeout(updateArrows, 50)
    })
    return () => cancelAnimationFrame(raf)
  }, [data, ma50, ma200d, ma200w, range, updateArrows])

  // Reposition arrows when crosses or range changes
  useEffect(() => {
    setTimeout(updateArrows, 50)
  }, [deathCrosses, goldenCrosses, priceBuys, priceSells, range, updateArrows])

  // Re-apply range when user changes the range selector (data hasn't changed, so no RAF needed)
  useEffect(() => {
    if (!chartRef.current || data.length === 0) return
    const secs = rangeToSeconds(range)
    const last = data[data.length - 1].time
    if (secs === Infinity) {
      chartRef.current.timeScale().fitContent()
    } else {
      chartRef.current.timeScale().setVisibleRange({ from: (last - secs) as Time, to: last as Time })
    }
    setTimeout(updateArrows, 50)
  }, [range, data, updateArrows])

  // Mark the high and low of the selected graph period on the crypto price scale.
  useEffect(() => {
    if (!candleRef.current || data.length === 0) return

    const candleSeries = candleRef.current
    if (periodHighLineRef.current) candleSeries.removePriceLine(periodHighLineRef.current)
    if (periodLowLineRef.current) candleSeries.removePriceLine(periodLowLineRef.current)

    const last = data[data.length - 1].time
    const secs = rangeToSeconds(range)
    const periodData = secs === Infinity
      ? data
      : data.filter((point) => point.time >= last - secs)
    if (periodData.length === 0) return

    const high = periodData.reduce((maximum, point) => Math.max(maximum, point.high), Number.NEGATIVE_INFINITY)
    const low = periodData.reduce((minimum, point) => Math.min(minimum, point.low), Number.POSITIVE_INFINITY)
    const guideColor = dark ? '#94a3b8' : '#64748b'

    periodHighLineRef.current = candleSeries.createPriceLine({
      price: high,
      color: guideColor,
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'Period high',
    })
    periodLowLineRef.current = candleSeries.createPriceLine({
      price: low,
      color: guideColor,
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'Period low',
    })

    return () => {
      if (periodHighLineRef.current) candleSeries.removePriceLine(periodHighLineRef.current)
      if (periodLowLineRef.current) candleSeries.removePriceLine(periodLowLineRef.current)
      periodHighLineRef.current = null
      periodLowLineRef.current = null
    }
  }, [data, range, dark])

  // Build price lookup for each cross (average of 50D and 200D at intersection)
  const ma50Map = new Map(ma50.map((p) => [p.time, p.value]))
  const ma200dMap = new Map(ma200d.map((p) => [p.time, p.value]))
  const avgPrice = (c: CrossPoint) => {
    const v50 = ma50Map.get(c.time) ?? 0
    const v200 = ma200dMap.get(c.time) ?? 0
    return (v50 + v200) / 2
  }

  const lastPrice = data.length ? data[data.length - 1].close : undefined
  const lastMa50 = ma50.length ? ma50[ma50.length - 1].value : undefined
  const lastMa200d = ma200d.length ? ma200d[ma200d.length - 1].value : undefined
  const lastMa200w = ma200w.length ? ma200w[ma200w.length - 1].value : undefined
  const lastM2 = m2.length ? m2[m2.length - 1].value : undefined

  const legendItems = [
    { label: symbol === 'BTC' ? 'BTC/USD' : symbol, color: '#22c55e', value: legendValues.price ?? lastPrice },
    { label: '50D MA', color: MA_COLORS.ma50, value: legendValues.ma50 ?? lastMa50 },
    { label: '200D MA', color: MA_COLORS.ma200d, value: legendValues.ma200d ?? lastMa200d },
    { label: '200W MA', color: MA_COLORS.ma200w, value: legendValues.ma200w ?? lastMa200w },
    ...(lastM2 !== undefined
      ? [{ label: 'M2 Supply', color: 'rgba(236, 72, 153, 0.7)', value: legendValues.m2 ?? lastM2, dashed: true }]
      : []),
  ]

  return (
    <div className="flex flex-col gap-3 h-full">
      <Legend items={legendItems} />
      <div className="flex-1 w-full relative">
        <div ref={containerRef} className="absolute inset-0" />
        {/* M2 label pinned to the last M2 data point */}
        <div ref={m2LabelRef} className="absolute text-xs font-semibold pointer-events-none"
          style={{ color: 'rgba(236, 72, 153, 0.8)', display: 'none', whiteSpace: 'nowrap' }}>
          M2
        </div>
        {/* Cross arrow overlays (death = red down, golden = green up) */}
        <div ref={overlayRef} className="absolute inset-0 pointer-events-none overflow-hidden">
          {/* Death cross arrows */}
          {deathCrosses.map((c) => (
            <div key={`d-${c.time}`} data-marker={c.time} data-dir="death" data-price={avgPrice(c)}
              className="absolute" style={{ display: 'none' }}>
              <svg width="16" height="16" viewBox="0 0 16 16">
                <polygon points="8,14 2,4 14,4" fill="#ef4444" />
                <rect x="7" y="0" width="2" height="5" fill="#ef4444" rx="1" />
              </svg>
            </div>
          ))}
          {/* Death cross dashed lines to time axis */}
          {deathCrosses.map((c) => (
            <div key={`dl-${c.time}`} data-line={c.time} data-price={avgPrice(c)}
              className="absolute" style={{ display: 'none', width: '1px', bottom: '28px',
                borderLeft: '1px dashed rgba(239,68,68,0.5)' }} />
          ))}
          {/* Golden cross arrows */}
          {goldenCrosses.map((c) => (
            <div key={`g-${c.time}`} data-marker={c.time} data-dir="golden" data-price={avgPrice(c)}
              className="absolute" style={{ display: 'none' }}>
              <svg width="16" height="16" viewBox="0 0 16 16">
                <polygon points="8,2 2,12 14,12" fill="#22c55e" />
                <rect x="7" y="11" width="2" height="5" fill="#22c55e" rx="1" />
              </svg>
            </div>
          ))}
          {/* Golden cross dashed lines to time axis */}
          {goldenCrosses.map((c) => (
            <div key={`gl-${c.time}`} data-line={c.time} data-price={avgPrice(c)}
              className="absolute" style={{ display: 'none', width: '1px', bottom: '28px',
                borderLeft: '1px dashed rgba(34,197,94,0.5)' }} />
          ))}
          {/* Price/50D MA close-cross arrows — 30% transparent and anchored to the 50D MA */}
          {priceBuys.map((c) => (
            <div key={`pb-${c.time}`} data-price-arrow={c.time} data-dir="price-up" data-price={ma50Map.get(c.time) ?? 0}
              className="absolute" style={{ display: 'none' }}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-label="Close crossed above 50-day moving average">
                <path d="M7 1 1 8h4v5h4V8h4L7 1Z" fill="rgba(134,239,172,0.7)" />
              </svg>
            </div>
          ))}
          {/* Price/50D MA close-cross arrows — 30% transparent and anchored to the 50D MA */}
          {priceSells.map((c) => (
            <div key={`ps-${c.time}`} data-price-arrow={c.time} data-dir="price-down" data-price={ma50Map.get(c.time) ?? 0}
              className="absolute" style={{ display: 'none' }}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-label="Close crossed below 50-day moving average">
                <path d="M7 13 1 6h4V1h4v5h4l-6 7Z" fill="rgba(252,165,165,0.7)" />
              </svg>
            </div>
          ))}
          {/* Gray dotted lines from each close/50D MA cross down to the time axis */}
          {[...priceBuys, ...priceSells].map((c) => (
            <div key={`pl-${c.time}`} data-line={c.time} data-price={ma50Map.get(c.time) ?? 0}
              className="absolute" style={{ display: 'none', width: '1px', bottom: '28px',
                borderLeft: '1px dotted rgba(128,128,128,0.5)' }} />
          ))}
        </div>
      </div>
    </div>
  )
}
