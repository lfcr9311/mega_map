import { useEffect, useMemo, useRef, useState } from "react"
import { RouteFirsPanel } from "./RouteFirsPanel"
import { SectionCard } from "./SectionCard"
import { legKey, type Planner, type RunwaySide } from "../hooks/usePlanner"
import { plannerApi, type Airport, type AirwayLevel, type Altitude, type Runway } from "../services/plannerApi"
import type { AreaNotamCsv, LatLon } from "../types"
import { DESVIAR_DE, notamsParaDesvio, OPCOES_DESVIO, type DesvioAreas } from "../utils/plannerNotams"
import { kmParaNm } from "../utils/format"

function fmtAlt(a?: Altitude | null) {
  if (!a?.ft) return "·"
  const v = a.ft.toLocaleString("pt-BR")
  if (a.desc === "+") return `≥${v}`
  if (a.desc === "-") return `≤${v}`
  if (a.desc === "B") return `~${v}`
  return v
}

function useAirportOptions(source: string | null, query: string) {
  const [options, setOptions] = useState<Airport[]>([])
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setOptions([])
      return
    }
    let alive = true
    const timer = setTimeout(() => {
      plannerApi.searchAirports(source, q).then(
        (list) => { if (alive) setOptions(list) },
        () => { if (alive) setOptions([]) }
      )
    }, 150)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [source, query])
  return options
}

function AirportInput(props: {
  id: string
  label: string
  source: string | null
  value: string
  onChange: (value: string) => void
  placeholder: string
}) {
  const options = useAirportOptions(props.source, props.value)
  return (
    <>
      <label className="label" htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        className="input"
        list={`${props.id}-list`}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value.toUpperCase())}
        placeholder={props.placeholder}
        autoComplete="off"
        spellCheck={false}
      />
      <datalist id={`${props.id}-list`}>
        {options.map((a) => (
          <option key={a.icao} value={a.icao}>
            {a.procedures ? `${a.procedures} procedimentos` : "aeródromo"}
          </option>
        ))}
      </datalist>
    </>
  )
}

function RunwayButtons(props: {
  title: string
  runways: Runway[]
  selected: string | null
  onPick: (runway: string) => void
}) {
  const [picked, setPicked] = useState<number | null>(null)
  const active = props.selected === null ? null : picked

  return (
    <div className="planner-rwy-col">
      <div className="label">{props.title}</div>
      {props.runways.map((r, index) => (
        <button
          key={`${r.ident}-${index}`}
          type="button"
          className={`btn btn-secondary planner-rwy ${active === index ? "planner-rwy-on" : ""}`}
          aria-pressed={active === index}
          onClick={() => {
            setPicked(index)
            props.onPick(r.ident)
          }}
        >
          RW{r.ident} · {r.bearing.toFixed(0)}° · {r.length_ft.toLocaleString("pt-BR")} ft
        </button>
      ))}
    </div>
  )
}

function FixInput(props: { value: string; disabled: boolean; virtual: boolean; onCommit: (ident: string) => Promise<boolean> }) {
  const [bad, setBad] = useState(false)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (ref.current) ref.current.value = props.value
    setBad(false)
  }, [props.value])

  async function commit() {
    const next = ref.current?.value.trim().toUpperCase() ?? ""
    if (!next || next === props.value) return
    setBad(!(await props.onCommit(next)))
  }

  return (
    <input
      ref={ref}
      className={`planner-fix ${props.virtual ? "planner-virtual" : ""} ${bad ? "planner-bad" : ""}`}
      defaultValue={props.value}
      disabled={props.disabled}
      spellCheck={false}
      aria-label={`Fixo ${props.value}`}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur()
      }}
    />
  )
}

const parseFirs = (text: string) => [...new Set(text.toUpperCase().split(/[\s,;]+/).filter(Boolean))]

type Props = {
  planner: Planner
  source: string | null
  level: AirwayLevel | null
  setLevel: (level: AirwayLevel | null) => void
  notams: AreaNotamCsv[]
}

const hojeUtc = () => new Date().toISOString().slice(0, 10)

export function PlannerSection({ planner, source, level, setLevel, notams }: Props) {
  const [origin, setOrigin] = useState("")
  const [destination, setDestination] = useState("")
  const [avoidFirs, setAvoidFirs] = useState("")
  const [dataDecolagem, setDataDecolagem] = useState(hojeUtc)
  const [horaDecolagem, setHoraDecolagem] = useState("")
  const [nivel, setNivel] = useState("")
  const [velocidade, setVelocidade] = useState("")
  const [resumoDesvio, setResumoDesvio] = useState("")
  const [desvio, setDesvio] = useState<DesvioAreas>("AMBAS")
  const { route } = planner
  const coordsRota = useMemo(
    () => (route?.points.length ? route.points.map((p): LatLon => [p.lat, p.lon]) : null),
    [route?.points]
  )

  async function calcular() {
    const hora = horaDecolagem.length === 4 ? horaDecolagem : ""
    const decolagem = hora ? Date.parse(`${dataDecolagem}T${hora.slice(0, 2)}:${hora.slice(2)}:00Z`) : null
    const nivelFt = nivel ? Number(nivel) * 100 : null

    const avoidKinds = DESVIAR_DE[desvio]
    let avoidNotamIds: string[] | null = null
    if (!avoidKinds.includes("NOTAM")) {
      setResumoDesvio(avoidKinds.length ? "Não desvia de NOTAM: só das áreas manuais e operacionais." : "Rota calculada sem desvio de áreas.")
    } else if (decolagem !== null || nivelFt !== null) {
      const coords = await Promise.all(
        [origin, destination].map((icao) =>
          plannerApi.airport(source, icao.trim().toUpperCase()).then(
            (a): [number, number] => [a.lat, a.lon],
            () => null
          )
        )
      )
      const escolha = notamsParaDesvio(notams, {
        decolagem: Number.isFinite(decolagem) ? decolagem : null,
        nivelFt: nivelFt !== null && Number.isFinite(nivelFt) ? nivelFt : null,
        origem: coords[0],
        destino: coords[1]
      })
      if (escolha) {
        avoidNotamIds = escolha.ids
        setResumoDesvio(`Desvio considera ${escolha.ids.length} de ${escolha.total} NOTAMs: os ativos no horário e na altitude do voo.`)
      }
    } else {
      setResumoDesvio(notams.length ? `Desvio considera todos os ${notams.length} NOTAMs (informe decolagem ou nível para filtrar).` : "")
    }

    await planner.calculate(origin, destination, level, parseFirs(avoidFirs), avoidNotamIds, avoidKinds)
  }

  function changeLevel(value: string) {
    const next = (value || null) as AirwayLevel | null
    setLevel(next)
    if (route) void planner.setLevel(next)
  }

  const pick = (side: RunwaySide) => (runway: string) => void planner.pickRunway(side, runway)

  return (
    <SectionCard title="Planejador de rota">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void calcular()
        }}
      >
        <AirportInput id="planner-origin" label="Origem" source={source} value={origin} onChange={setOrigin} placeholder="SBGR" />
        <AirportInput id="planner-destination" label="Destino" source={source} value={destination} onChange={setDestination} placeholder="SBBR" />

        <label className="label" htmlFor="planner-level">Aerovias</label>
        <select id="planner-level" className="select" value={level ?? ""} onChange={(e) => changeLevel(e.target.value)}>
          <option value="">Todas</option>
          <option value="H">Só alta (U…)</option>
          <option value="L">Só baixa</option>
        </select>

        <label className="label" htmlFor="planner-desvio">Desviar de</label>
        <select id="planner-desvio" className="select" value={desvio} onChange={(e) => setDesvio(e.target.value as DesvioAreas)}>
          {OPCOES_DESVIO.map((o) => (
            <option key={o.valor} value={o.valor}>{o.rotulo}</option>
          ))}
        </select>

        <div className="field-row">
          <div>
            <label className="label" htmlFor="planner-dep-date">Decolagem (UTC)</label>
            <input
              id="planner-dep-date"
              type="date"
              className="input"
              value={dataDecolagem}
              onChange={(e) => setDataDecolagem(e.target.value || hojeUtc())}
            />
          </div>
          <div>
            <label className="label" htmlFor="planner-dep-time">Hora (HHMM)</label>
            <input
              id="planner-dep-time"
              className="input mono"
              value={horaDecolagem}
              onChange={(e) => setHoraDecolagem(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="opcional"
              inputMode="numeric"
            />
          </div>
        </div>

        <div className="field-row">
          <div>
            <label className="label" htmlFor="planner-fl">Nível de cruzeiro (FL)</label>
            <input
              id="planner-fl"
              className="input mono"
              value={nivel}
              onChange={(e) => setNivel(e.target.value.replace(/\D/g, "").slice(0, 3))}
              placeholder="opcional, ex.: 350"
              inputMode="numeric"
            />
          </div>
          <div>
            <label className="label" htmlFor="planner-speed">Velocidade (kt)</label>
            <input
              id="planner-speed"
              className="input mono"
              value={velocidade}
              onChange={(e) => setVelocidade(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="opcional, ex.: 450"
              inputMode="numeric"
            />
          </div>
        </div>

        <label className="label" htmlFor="planner-avoid-firs">Evitar FIRs</label>
        <input
          id="planner-avoid-firs"
          className="input"
          value={avoidFirs}
          onChange={(e) => setAvoidFirs(e.target.value.toUpperCase())}
          placeholder="SBAZ, SKED"
          autoComplete="off"
          spellCheck={false}
        />

        <div className="button-group">
          <button type="submit" className="btn btn-primary" disabled={planner.busy}>
            {planner.busy ? "Calculando..." : "Calcular rota"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setOrigin(destination)
              setDestination(origin)
            }}
          >
            Inverter
          </button>
          <button type="button" className="btn btn-secondary" onClick={planner.clear} disabled={!route}>
            Limpar
          </button>
        </div>
      </form>

      {resumoDesvio && route ? <p className="hint">{resumoDesvio}</p> : null}
      {planner.error ? <div className="alert alert-error">{planner.error}</div> : null}
      {planner.warnings.map((warning) => (
        <div key={warning} className="alert planner-warning">{warning}</div>
      ))}

      {route?.points.length ? (
        <>
          <p className="hint">
            Arraste a linha da rota no mapa até onde quer passar: a rota é recalculada pelo fixo mais próximo, ainda
            desviando das áreas. Clique num ponto amarelo para removê-lo.
          </p>
          {route.viaPoints.length ? (
            <div className="planner-via-row">
              <span>Passando por: <strong>{route.viaPoints.map((p) => p.ident).join(", ")}</strong></span>
              <button type="button" className="btn btn-ghost" onClick={planner.clearVia} disabled={planner.busy}>
                Limpar
              </button>
            </div>
          ) : null}

          <div className="planner-stats">
            <div><strong>{Math.round(kmParaNm(route.km)).toLocaleString("pt-BR")}</strong><span>NM</span></div>
            <div>
              <strong>{route.directKm > 0 ? `+${((route.km / route.directKm - 1) * 100).toFixed(1)}%` : "0.0%"}</strong>
              <span>vs ortodrômica</span>
            </div>
            <div><strong>{route.legs.length}</strong><span>pernas</span></div>
          </div>

          {planner.depRunways.length || planner.arrRunways.length ? (
            <div className="planner-rwys">
              <RunwayButtons title="Pista de saída" runways={planner.depRunways} selected={route.runwayDep} onPick={pick("dep")} />
              <RunwayButtons title="Pista de chegada" runways={planner.arrRunways} selected={route.runwayArr} onPick={pick("arr")} />
            </div>
          ) : (
            <div className="section-mini-info">Esta fonte não tem pistas nem SID/STAR para este par.</div>
          )}

          {planner.sids.length ? (
            <>
              <label className="label" htmlFor="planner-sid">SID</label>
              <select
                id="planner-sid"
                className="select"
                value={route.sid ?? ""}
                onChange={(e) => void planner.setProcedure("sid", e.target.value || null)}
              >
                <option value="">— nenhum —</option>
                {planner.sids.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </>
          ) : null}

          {planner.stars.length ? (
            <>
              <label className="label" htmlFor="planner-star">STAR</label>
              <select
                id="planner-star"
                className="select"
                value={route.star ?? ""}
                onChange={(e) => void planner.setProcedure("star", e.target.value || null)}
              >
                <option value="">— nenhum —</option>
                {planner.stars.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </>
          ) : null}

          <div className="planner-table-wrap" onMouseLeave={() => planner.setHoveredLeg(null)}>
            <table className="planner-table">
              <thead>
                <tr><th>De</th><th>Para</th><th>Aerovia</th><th>Alt</th><th>NM</th><th aria-label="Editar" /></tr>
              </thead>
              <tbody>
                {route.legs.map((leg, k) => {
                  const a = route.points[k]
                  const b = route.points[k + 1]
                  const dct = route.dct.has(legKey(a, b))
                  const last = k + 1 === route.points.length - 1
                  const altitude = b.altitude ?? (b.id !== null ? route.altitudes.get(b.id) : null)
                  return (
                    <tr
                      key={`${k}-${a.ident}-${b.ident}`}
                      className={planner.hoveredLeg === k ? "planner-hover" : ""}
                      onMouseEnter={() => planner.setHoveredLeg(k)}
                    >
                      <td className={a.kind === "V" ? "planner-virtual" : ""}>{a.ident}</td>
                      <td>
                        <FixInput
                          value={b.ident}
                          disabled={last}
                          virtual={b.kind === "V"}
                          onCommit={(ident) => planner.replaceFix(k, ident)}
                        />
                      </td>
                      <td>
                        <button type="button" className="planner-awy" title="Alternar DCT" onClick={() => planner.toggleDct(k)}>
                          {dct ? "DCT" : leg.airway || "DCT"}
                        </button>
                      </td>
                      <td>{fmtAlt(altitude)}</td>
                      <td>{kmParaNm(leg.km).toFixed(1)}</td>
                      <td className="planner-edit">
                        <button type="button" title="Inserir fixo depois" onClick={() => void planner.insertAfter(k)}>+</button>
                        {last ? null : (
                          <button type="button" title={`Remover ${b.ident}`} onClick={() => void planner.remove(k)}>×</button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      <RouteFirsPanel
        coords={coordsRota}
        horarioDecolagem={horaDecolagem || undefined}
        velocidadeKt={velocidade ? Number(velocidade) : undefined}
      />
    </SectionCard>
  )
}
