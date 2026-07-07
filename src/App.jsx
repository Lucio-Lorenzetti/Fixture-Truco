import { useState, useEffect } from 'react';

// ---------- Utilidades ----------

let contadorId = 0;
const uid = () => `${Date.now()}_${contadorId++}`;

// Empareja el pool RESPETANDO EL ORDEN recibido (sin sortear).
// Si el número de parejas es impar, la última de la lista queda libre (bye).
function armarLlaves(pool, numero) {
  const llaves = [];
  for (let i = 0; i < pool.length; i += 2) {
    const parejaA = pool[i];
    const parejaB = pool[i + 1] ?? null;
    if (parejaB) {
      llaves.push({ id: uid(), parejaA, parejaB, ganadorId: null, bye: false });
    } else {
      llaves.push({ id: uid(), parejaA, parejaB: null, ganadorId: parejaA.id, bye: true });
    }
  }
  return { id: uid(), numero, llaves };
}

function nombreRonda(ronda) {
  const cant = ronda.llaves.length;
  if (cant === 1) return 'Final';
  if (cant === 2) return 'Semifinales';
  if (cant === 4) return 'Cuartos de Final';
  if (cant === 8) return 'Octavos de Final';
  if (cant === 16) return 'Dieciseisavos de Final';
  return `Ronda ${ronda.numero}`;
}

const normalizar = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const ESTADO_INICIAL = {
  fase: 'inscripcion', // 'inscripcion' | 'torneo'
  parejas: [], // [{id, nombre, reengancheCount}] durante inscripción
  rondas: [], // [{id, numero, llaves:[{id, parejaA, parejaB, ganadorId, bye}]}]
  eliminados: [], // [{id, nombre, reengancheCount, reengancheTipo}]
  pendientesReenganche: [], // parejas elegidas para volver a entrar en la próxima ronda
  campeon: null,
};

export default function App() {
  const [estado, setEstado] = useState(() => {
    try {
      const guardado = JSON.parse(localStorage.getItem('torneoTruco'));
      return guardado ? { ...ESTADO_INICIAL, ...guardado } : ESTADO_INICIAL;
    } catch {
      return ESTADO_INICIAL;
    }
  });

  const { fase, parejas, rondas, eliminados, pendientesReenganche, campeon } = estado;

  useEffect(() => {
    localStorage.setItem('torneoTruco', JSON.stringify(estado));
  }, [estado]);

  const set = (patch) => setEstado((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));

  // ---------- Inscripción ----------

  const [nombre, setNombre] = useState('');
  const [errorNombre, setErrorNombre] = useState('');

  const agregarPareja = () => {
    const limpio = nombre.trim();
    if (!limpio) return;

    const yaExiste = parejas.some((p) => normalizar(p.nombre) === normalizar(limpio));
    if (yaExiste) {
      setErrorNombre(`Ya hay una pareja anotada como "${limpio}". Usá otro nombre.`);
      return;
    }

    setErrorNombre('');
    set((p) => ({ parejas: [...p.parejas, { id: uid(), nombre: limpio, reengancheCount: 0 }] }));
    setNombre('');
  };

  const quitarPareja = (id) => {
    set((p) => ({ parejas: p.parejas.filter((x) => x.id !== id) }));
  };

  const iniciarTorneo = () => {
    if (parejas.length < 2) return;
    // Respeta el orden de carga: pareja 1 vs pareja 2, pareja 3 vs pareja 4, etc.
    const primeraRonda = armarLlaves(parejas, 1);
    set({
      rondas: [primeraRonda],
      fase: 'torneo',
      parejas: [], // ya se usaron para armar las llaves, se vacía la lista de inscripción
      eliminados: [],
      pendientesReenganche: [],
      campeon: null,
    });
  };

  // ---------- Torneo ----------

  const rondaActual = rondas[rondas.length - 1];
  const rondaCompleta = rondaActual ? rondaActual.llaves.every((l) => l.ganadorId) : false;

  const marcarGanador = (llaveId, ganadorId) => {
    const llave = rondaActual.llaves.find((l) => l.id === llaveId);
    if (!llave || llave.ganadorId) return;
    const perdedor = llave.parejaA.id === ganadorId ? llave.parejaB : llave.parejaA;

    set((p) => ({
      rondas: p.rondas.map((r, idx) =>
        idx !== p.rondas.length - 1
          ? r
          : { ...r, llaves: r.llaves.map((l) => (l.id === llaveId ? { ...l, ganadorId } : l)) }
      ),
      eliminados: perdedor ? [...p.eliminados, perdedor] : p.eliminados,
    }));
  };

  // Marca a la pareja para volver a entrar en la próxima ronda (máx. 2 veces).
  const seleccionarReenganche = (pareja) => {
    const usados = pareja.reengancheCount || 0;
    if (usados >= 2) return;
    const nuevoCount = usados + 1;
    const tipo = nuevoCount === 1 ? 'Primer Reenganche' : 'Segundo Reenganche';
    const actualizada = { ...pareja, reengancheCount: nuevoCount, reengancheTipo: tipo };
    set((p) => ({
      eliminados: p.eliminados.filter((x) => x.id !== pareja.id),
      pendientesReenganche: [...p.pendientesReenganche, actualizada],
    }));
  };

  const cancelarReenganche = (pareja) => {
    const revertida = {
      ...pareja,
      reengancheCount: Math.max((pareja.reengancheCount || 1) - 1, 0),
      reengancheTipo: null,
    };
    set((p) => ({
      pendientesReenganche: p.pendientesReenganche.filter((x) => x.id !== pareja.id),
      eliminados: [...p.eliminados, revertida],
    }));
  };

  const vaciarEliminados = () => set({ eliminados: [] });

  // Ganadores en el mismo orden de las llaves (bracket coherente entre rondas).
  // Las parejas re-enganchadas tienen PRIORIDAD: se cruzan primero entre sí,
  // en el orden en que fueron seleccionadas. Si sobra una sin par, se suma
  // al pool de ganadores normales.
  const generarSiguienteRonda = () => {
    const ganadores = rondaActual.llaves.map((l) =>
      l.bye ? l.parejaA : l.ganadorId === l.parejaA.id ? l.parejaA : l.parejaB
    );

    const llavesReenganche = [];
    let sobrante = null;
    for (let i = 0; i < pendientesReenganche.length; i += 2) {
      const a = pendientesReenganche[i];
      const b = pendientesReenganche[i + 1];
      if (b) {
        llavesReenganche.push({ id: uid(), parejaA: a, parejaB: b, ganadorId: null, bye: false });
      } else {
        sobrante = a;
      }
    }

    const poolNormal = sobrante ? [...ganadores, sobrante] : ganadores;
    const total = ganadores.length + pendientesReenganche.length;

    if (total <= 1) {
      set({ campeon: poolNormal[0] ?? ganadores[0] ?? null, pendientesReenganche: [], eliminados: [] });
      return;
    }

    const rondaNormal = armarLlaves(poolNormal, rondas.length + 1);
    const nueva = {
      id: uid(),
      numero: rondas.length + 1,
      llaves: [...llavesReenganche, ...rondaNormal.llaves],
    };

    set((p) => ({ rondas: [...p.rondas, nueva], pendientesReenganche: [], eliminados: [] }));
  };

  const reiniciarTorneo = () => {
    localStorage.removeItem('torneoTruco');
    setEstado(ESTADO_INICIAL);
  };

  // ---------- Render: Inscripción ----------

  if (fase === 'inscripcion') {
    return (
      <div className="min-h-screen bg-slate-950 text-white">
        <div className="max-w-2xl mx-auto p-6 md:p-10">
          <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-2">Torneo de Truco</p>
          <h1 className="text-4xl font-black mb-8 tracking-tight">Inscripción de Parejas</h1>

          <form
            className="mb-1"
            onSubmit={(e) => {
              e.preventDefault();
              agregarPareja();
            }}
          >
            <div className="flex gap-2">
              <input
                className={`flex-1 bg-slate-900 border outline-none rounded-md p-3 text-white placeholder:text-slate-500
                  ${errorNombre ? 'border-red-500' : 'border-slate-700 focus:border-amber-400'}`}
                value={nombre}
                onChange={(e) => {
                  setNombre(e.target.value);
                  if (errorNombre) setErrorNombre('');
                }}
                placeholder="Nombre de la pareja (ej: Juan y Pedro)"
                autoFocus
              />
              <button className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold px-5 rounded-md transition">
                Agregar
              </button>
            </div>
          </form>
          {errorNombre && <p className="text-red-400 text-xs mb-4">{errorNombre}</p>}
          {!errorNombre && <div className="mb-4" />}

          <div className="flex items-center justify-between mb-3">
            <h2 className="text-slate-400 text-sm font-bold uppercase tracking-wider">
              Parejas inscriptas ({parejas.length})
            </h2>
          </div>

          <ul className="mb-8 divide-y divide-slate-800 border border-slate-800 rounded-md overflow-hidden">
            {parejas.length === 0 && (
              <li className="p-4 text-slate-500 text-sm">Todavía no hay parejas inscriptas.</li>
            )}
            {parejas.map((p, i) => (
              <li key={p.id} className="flex items-center justify-between p-3 bg-slate-900/50">
                <span>
                  <span className="text-amber-400 font-mono text-sm mr-3">{String(i + 1).padStart(2, '0')}</span>
                  {p.nombre}
                </span>
                <button
                  onClick={() => quitarPareja(p.id)}
                  className="text-slate-500 hover:text-red-400 text-xs uppercase font-bold"
                >
                  Quitar
                </button>
              </li>
            ))}
          </ul>

          <button
            disabled={parejas.length < 2}
            onClick={iniciarTorneo}
            className="w-full p-4 rounded-md font-black uppercase tracking-wide transition
              bg-amber-400 text-slate-950 hover:bg-amber-300
              disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed"
          >
            {parejas.length < 2 ? 'Necesitás al menos 2 parejas' : 'Generar Llaves y Comenzar'}
          </button>
        </div>
      </div>
    );
  }

  // ---------- Render: Torneo (bracket a dos lados, estilo Mundial) ----------

  const finalRound = rondas.find((r) => r.llaves.length === 1) || null;
  const rondasSinFinal = finalRound ? rondas.filter((r) => r.id !== finalRound.id) : rondas;
  const rondasSplit = rondasSinFinal.map((r) => {
    const mid = Math.ceil(r.llaves.length / 2);
    return { ronda: r, izquierda: r.llaves.slice(0, mid), derecha: r.llaves.slice(mid) };
  });

  const esJugable = (ronda) => !!rondaActual && ronda.id === rondaActual.id && !campeon;

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <div className="max-w-full p-6 md:p-10">
        <div className="flex items-center justify-between mb-8">
          <div>
            <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-1">Torneo de Truco</p>
            <h1 className="text-3xl font-black tracking-tight">Llaves del Torneo</h1>
          </div>
          <button
            onClick={reiniciarTorneo}
            className="text-slate-500 hover:text-red-400 text-xs uppercase font-bold border border-slate-800 rounded-md px-3 py-2"
          >
            Reiniciar Torneo
          </button>
        </div>

        {campeon && (
          <div className="mb-10 bg-gradient-to-r from-amber-500/20 via-amber-400/10 to-transparent border border-amber-400/40 rounded-lg p-8 text-center">
            <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-2">🏆 Campeón del Torneo</p>
            <p className="text-4xl font-black">{campeon.nombre}</p>
          </div>
        )}

        {/* Bracket a dos lados, converge en el centro */}
        <div className="flex justify-center items-stretch gap-6 md:gap-10 overflow-x-auto pb-6">
          {/* Lado izquierdo: ronda 1 más afuera, rondas siguientes hacia el centro */}
          <div className="flex items-stretch gap-6 md:gap-10">
            {rondasSplit.map(({ ronda, izquierda }) => (
              <RoundColumn
                key={ronda.id + '-izq'}
                nombre={nombreRonda(ronda)}
                llaves={izquierda}
                jugable={esJugable(ronda)}
                onElegir={(llaveId, ganadorId) => marcarGanador(llaveId, ganadorId)}
              />
            ))}
          </div>

          {/* Centro: final + campeón */}
          <div className="flex flex-col items-center justify-center px-4 md:px-10 min-w-[240px]">
            <div className="text-5xl mb-3">🏆</div>
            <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-4">
              {campeon ? 'Campeón' : 'Gran Final'}
            </p>
            {finalRound ? (
              <div className="w-full max-w-[240px] flex flex-col gap-4">
                {finalRound.llaves.map((llave) => (
                  <LlaveCard
                    key={llave.id}
                    llave={llave}
                    jugable={esJugable(finalRound)}
                    onElegir={(ganadorId) => marcarGanador(llave.id, ganadorId)}
                  />
                ))}
              </div>
            ) : (
              <p className="text-slate-600 text-xs text-center max-w-[200px]">
                Cuando lleguen los dos finalistas, la llave se arma acá.
              </p>
            )}
          </div>

          {/* Lado derecho: ronda 1 más afuera (extremo derecho), rondas siguientes hacia el centro */}
          <div className="flex items-stretch gap-6 md:gap-10 flex-row-reverse">
            {rondasSplit.map(({ ronda, derecha }) => (
              <RoundColumn
                key={ronda.id + '-der'}
                nombre={nombreRonda(ronda)}
                llaves={derecha}
                jugable={esJugable(ronda)}
                onElegir={(llaveId, ganadorId) => marcarGanador(llaveId, ganadorId)}
              />
            ))}
          </div>
        </div>

        {/* Panel de re-enganche + generar próxima ronda */}
        {!campeon && rondaCompleta && (
          <div className="mt-10 bg-slate-900 border border-amber-400/30 rounded-lg p-6">
            <h3 className="font-bold text-amber-400 uppercase text-sm tracking-wider mb-3">Ronda completa</h3>
            {pendientesReenganche.length > 0 && (
              <div className="mb-4">
                <p className="text-slate-400 text-xs uppercase font-bold mb-2">
                  Re-enganchadas para la próxima ronda (se cruzan primero entre sí)
                </p>
                <ul className="flex flex-wrap gap-2">
                  {pendientesReenganche.map((p) => (
                    <li
                      key={p.id}
                      className="bg-cyan-400/10 border border-cyan-400/40 text-cyan-300 text-sm px-3 py-1 rounded-full flex items-center gap-2"
                    >
                      {p.nombre}
                      <span className="text-[9px] uppercase font-bold opacity-70">{p.reengancheTipo}</span>
                      <button onClick={() => cancelarReenganche(p)} className="text-cyan-500 hover:text-red-400">
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button
              onClick={generarSiguienteRonda}
              className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wide px-6 py-3 rounded-md"
            >
              Generar Próxima Ronda
            </button>
          </div>
        )}

        {/* Lista de eliminados */}
        <div className="mt-10 border-t border-slate-800 pt-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-red-400 uppercase text-sm tracking-wider">
              Parejas Eliminadas ({eliminados.length})
            </h2>
            {eliminados.length > 0 && (
              <button
                onClick={vaciarEliminados}
                className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-md uppercase font-bold"
              >
                Vaciar lista
              </button>
            )}
          </div>
          <ul className="flex flex-wrap gap-2">
            {eliminados.length === 0 && <li className="text-slate-600 text-sm">No hay parejas eliminadas.</li>}
            {eliminados.map((p) => {
              const usados = p.reengancheCount || 0;
              return (
                <li
                  key={p.id}
                  className="bg-slate-900 border border-slate-800 text-slate-300 text-sm px-3 py-1.5 rounded-full flex items-center gap-2"
                >
                  {p.nombre}
                  {usados > 0 && <span className="text-[9px] text-slate-500 font-bold">({usados}/2)</span>}
                  {!campeon &&
                    rondaCompleta &&
                    (usados < 2 ? (
                      <button
                        onClick={() => seleccionarReenganche(p)}
                        className="text-[10px] bg-amber-400 text-slate-950 font-bold uppercase px-2 py-0.5 rounded-full hover:bg-amber-300"
                      >
                        Re-enganche
                      </button>
                    ) : (
                      <span className="text-[9px] text-slate-600 uppercase font-bold">Sin reenganches</span>
                    ))}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

// ---------- Columna de una ronda (mitad del bracket) ----------

function RoundColumn({ nombre, llaves, jugable, onElegir }) {
  if (llaves.length === 0) return null;
  return (
    <div className="min-w-[220px] flex flex-col">
      <h2 className="text-amber-400 text-sm font-bold uppercase tracking-wider text-center border-b border-amber-400/30 pb-2 mb-4">
        {nombre}
      </h2>
      <div className="flex-1 flex flex-col justify-around gap-4">
        {llaves.map((llave) => (
          <LlaveCard
            key={llave.id}
            llave={llave}
            jugable={jugable}
            onElegir={(ganadorId) => onElegir(llave.id, ganadorId)}
          />
        ))}
      </div>
    </div>
  );
}

// ---------- Tarjeta de una llave ----------

function LlaveCard({ llave, jugable, onElegir }) {
  const { parejaA, parejaB, ganadorId, bye } = llave;

  if (bye) {
    return (
      <div className="border border-slate-800 bg-slate-900/50 rounded-md p-4">
        <p className="font-semibold text-slate-200">{parejaA.nombre}</p>
        <div className="flex items-center gap-2 mt-1">
          <p className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">Libre (bye)</p>
          {parejaA.reengancheTipo && (
            <p className="text-[10px] uppercase font-bold text-cyan-400 tracking-wider">{parejaA.reengancheTipo}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="border border-slate-800 bg-slate-900/50 rounded-md overflow-hidden">
      <FilaPareja
        pareja={parejaA}
        esGanadora={ganadorId === parejaA.id}
        decidido={!!ganadorId}
        jugable={jugable}
        onElegir={() => onElegir(parejaA.id)}
      />
      <div className="h-px bg-slate-800" />
      <FilaPareja
        pareja={parejaB}
        esGanadora={ganadorId === parejaB.id}
        decidido={!!ganadorId}
        jugable={jugable}
        onElegir={() => onElegir(parejaB.id)}
      />
    </div>
  );
}

function FilaPareja({ pareja, esGanadora, decidido, jugable, onElegir }) {
  const puedeElegir = jugable && !decidido;
  return (
    <button
      disabled={!puedeElegir}
      onClick={onElegir}
      className={`w-full text-left p-3 flex items-center justify-between transition
        ${esGanadora ? 'bg-amber-400/10' : ''}
        ${puedeElegir ? 'hover:bg-slate-800 cursor-pointer' : 'cursor-default'}
      `}
    >
      <span className="flex flex-col">
        <span className={esGanadora ? 'text-amber-400 font-bold' : decidido ? 'text-slate-600' : 'text-slate-200'}>
          {pareja.nombre}
        </span>
        {pareja.reengancheTipo && (
          <span className="text-[9px] uppercase font-bold text-cyan-400 tracking-wide">{pareja.reengancheTipo}</span>
        )}
      </span>
      {esGanadora && <span className="text-amber-400 text-xs">🏆</span>}
    </button>
  );
}
