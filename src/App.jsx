import { useState, useEffect, useRef } from 'react';

// ---------- Utilidades ----------

let contadorId = 0;
const uid = () => `${Date.now()}_${contadorId++}`;

const normalizar = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');

// Arma la Ronda 1 a partir de las mesas asignadas manualmente en la inscripción.
// Cada mesa junta como máximo 2 parejas (se valida al inscribir). Como las
// mesas salen por sorteo, puede quedar más de una mesa con una sola pareja:
// esas parejas sueltas se cruzan ENTRE SÍ para que quede a lo sumo un libre
// en toda la ronda, en vez de repartir un bye por cada mesa incompleta.
function armarRondaUnoDesdeMesas(parejas) {
  const porMesa = new Map();
  parejas.forEach((p) => {
    const arr = porMesa.get(p.mesa) || [];
    arr.push(p);
    porMesa.set(p.mesa, arr);
  });

  const mesasOrdenadas = [...porMesa.keys()].sort((a, b) => a - b);
  const llaves = [];
  const sueltas = [];

  mesasOrdenadas.forEach((mesaNum) => {
    const [parejaA, parejaB] = porMesa.get(mesaNum);
    if (parejaB) {
      llaves.push({ id: uid(), parejaA, parejaB, ganadorId: null, bye: false, mesa: mesaNum });
    } else {
      sueltas.push({ pareja: parejaA, mesa: mesaNum });
    }
  });

  for (let i = 0; i < sueltas.length; i += 2) {
    const a = sueltas[i];
    const b = sueltas[i + 1];
    if (b) {
      llaves.push({
        id: uid(),
        parejaA: a.pareja,
        parejaB: b.pareja,
        ganadorId: null,
        bye: false,
        mesaA: a.mesa,
        mesaB: b.mesa,
      });
    } else {
      llaves.push({
        id: uid(),
        parejaA: { ...a.pareja, yaTuvoLibre: true },
        parejaB: null,
        ganadorId: a.pareja.id,
        bye: true,
        mesa: a.mesa,
      });
    }
  }

  return { id: uid(), numeroGlobal: 1, llaves };
}

// Empareja el pool RESPETANDO EL ORDEN recibido (sin sortear).
// Si el número de parejas es impar, alguien queda libre: se busca desde el
// final de la lista a la primera pareja que TODAVÍA no haya tenido un libre
// antes, para que nadie pase gratis dos veces.
function armarLlaves(pool, numeroGlobal) {
  if (pool.length % 2 === 0) {
    const llaves = [];
    for (let i = 0; i < pool.length; i += 2) {
      llaves.push({ id: uid(), parejaA: pool[i], parejaB: pool[i + 1], ganadorId: null, bye: false });
    }
    return { id: uid(), numeroGlobal, llaves };
  }

  let indiceLibre = pool.length - 1;
  while (indiceLibre >= 0 && pool[indiceLibre].yaTuvoLibre) {
    indiceLibre--;
  }
  if (indiceLibre < 0) indiceLibre = pool.length - 1; // ya todos tuvieron un libre alguna vez

  const libre = { ...pool[indiceLibre], yaTuvoLibre: true };
  const resto = pool.filter((_, i) => i !== indiceLibre);

  const llaves = [];
  for (let i = 0; i < resto.length; i += 2) {
    llaves.push({ id: uid(), parejaA: resto[i], parejaB: resto[i + 1], ganadorId: null, bye: false });
  }
  llaves.push({ id: uid(), parejaA: libre, parejaB: null, ganadorId: libre.id, bye: true });

  return { id: uid(), numeroGlobal, llaves };
}

function nombreRonda(ronda) {
  if (ronda.numeroGlobal === 1) return 'Ronda 1 (Mesas)';
  if (ronda.llaves.length === 1) return 'Semifinal';
  return `Ronda ${ronda.numeroGlobal}`;
}

// Calcula a qué mesa pasa el ganador de una llave, según su posición dentro
// de la ronda actual (el cruce siguiente siempre junta la posición 2i con la
// 2i+1). En Versión 1, Invictos usa mesas IMPARES y Reenganchados mesas
// PARES, para que el organizador distinga los dos lados a simple vista. En
// Versión 2 (bracket único) se usa numeración simple.
function proximaMesa(posicion, totalEnRonda, paridad) {
  if (totalEnRonda <= 1) return null;
  const slot = Math.floor(posicion / 2) + 1;
  if (paridad === 'impar') return slot * 2 - 1;
  if (paridad === 'par') return slot * 2;
  return slot;
}

// Precalcula la próxima mesa de cada llave según su posición REAL dentro de
// la ronda (antes de repartir esas llaves en columnas separadas para el
// dibujo), para que el cálculo no dependa de en qué columna termine
// mostrándose cada una.
function conProximaMesa(llaves, paridad) {
  const total = llaves.length;
  return llaves.map((l, idx) => ({ ...l, _proximaMesa: total > 1 ? proximaMesa(idx, total, paridad) : null }));
}

// Busca la mesa asignada a una pareja dentro de una ronda ya armada (o null
// si esa ronda no existe o la pareja no está en ninguna llave suya).
function mesaDeParejaEnRonda(ronda, parejaId) {
  if (!ronda) return null;
  const llave = ronda.llaves.find((l) => l.parejaA.id === parejaId || l.parejaB?.id === parejaId);
  return llave ? (llave.mesa ?? null) : null;
}

// Asigna la mesa DONDE SE JUEGA cada llave de una ronda (a partir de la
// Ronda 2), en el momento en que la ronda se arma — no solo como promesa
// para después de ganar. Usa la misma numeración que prometió la ronda
// anterior (posición -> mesa), para que la mesa 1 anunciada sea, en efecto,
// la mesa 1 del cruce siguiente.
function conMesaAsignada(llaves, paridad) {
  return llaves.map((l, idx) => ({ ...l, mesa: proximaMesa(idx * 2, llaves.length * 2, paridad) }));
}

// Versión 2: al arrancar la Ronda 1 (mesas), cada pareja queda "adscripta" a
// un lado del cuadro (mitad izquierda / mitad derecha) para el resto del
// torneo, incluso si se reenganchan más adelante — así el póster de
// torneo se mantiene estable en vez de reacomodarse ronda a ronda.
function asignarLadoRondaUno(ronda) {
  const mitad = Math.ceil(ronda.llaves.length / 2);
  const llaves = ronda.llaves.map((llave, idx) => {
    const lado = idx < mitad ? 'izquierda' : 'derecha';
    return {
      ...llave,
      lado,
      parejaA: { ...llave.parejaA, lado },
      parejaB: llave.parejaB ? { ...llave.parejaB, lado } : null,
    };
  });
  return { ...ronda, llaves };
}

function iniciarLado(pool, numeroGlobal) {
  if (pool.length <= 1) {
    return { rondas: [], pendientesReenganche: [], finalista: pool[0] ?? null };
  }
  const ronda1 = armarLlaves(pool, numeroGlobal);
  return {
    rondas: [{ ...ronda1, llaves: conMesaAsignada(ronda1.llaves, 'impar') }],
    pendientesReenganche: [],
    finalista: null,
  };
}

// Genera la siguiente ronda de Invictos (izquierda), Versión 1. Este lado
// nunca recibe reenganches nuevos, así que solo hace falta seguir con sus
// ganadores.
function generarRondaLado(ladoState, numeroGlobal) {
  const rondaActual = ladoState.rondas[ladoState.rondas.length - 1];
  const ganadores = rondaActual.llaves.map((l) =>
    l.bye ? l.parejaA : l.ganadorId === l.parejaA.id ? l.parejaA : l.parejaB
  );

  if (ganadores.length <= 1) {
    return { ...ladoState, finalista: ganadores[0] ?? null };
  }

  const ronda = armarLlaves(ganadores, numeroGlobal);
  const rondaConMesa = { ...ronda, llaves: conMesaAsignada(ronda.llaves, 'impar') };
  return { ...ladoState, rondas: [...ladoState.rondas, rondaConMesa] };
}

// Avanza el lado de Reenganchados (derecha), Versión 1: recibe entradas
// nuevas en cada ronda mientras la ventana de reenganche esté abierta. Si en
// algún momento queda una sola pareja y TODAVÍA pueden llegar más
// reenganchados, esa pareja se deja "esperando rival" en vez de declararla
// finalista de una: recién se declara finalista cuando ya no puede sumarse
// nadie más.
function avanzarDerecha(derecha, numeroGlobal, reengancheAbierto) {
  if (derecha.finalista) return derecha;

  // Si ya quedamos "esperando rival" en un llamado anterior, el ganador que
  // está esperando ya fue volcado a pendientesReenganche: no hay que
  // volver a leerlo de la última ronda o terminaría duplicado (jugando
  // contra una copia de sí mismo).
  const rondaActual = derecha.rondas[derecha.rondas.length - 1];
  const ganadores = derecha.esperando
    ? []
    : rondaActual
      ? rondaActual.llaves.map((l) => (l.bye ? l.parejaA : l.ganadorId === l.parejaA.id ? l.parejaA : l.parejaB))
      : [];
  const pool = [...ganadores, ...derecha.pendientesReenganche];

  if (pool.length === 0) {
    return { ...derecha, pendientesReenganche: [], esperando: false };
  }

  if (pool.length === 1) {
    if (reengancheAbierto) {
      return { ...derecha, pendientesReenganche: pool, esperando: true };
    }
    return { ...derecha, finalista: pool[0], pendientesReenganche: [], esperando: false };
  }

  const ronda = armarLlaves(pool, numeroGlobal);
  const rondaConMesa = { ...ronda, llaves: conMesaAsignada(ronda.llaves, 'par') };
  return { ...derecha, rondas: [...derecha.rondas, rondaConMesa], pendientesReenganche: [], esperando: false };
}

// Avanza el bracket ÚNICO de Versión 2. Las parejas reenganchadas tienen
// prioridad: se cruzan primero entre sí (llavesReenganche); si sobra una
// (número impar de reenganchados), esa se mezcla con los ganadores del
// bracket, permitiendo el cruce reenganchado-vs-no-reenganchado en
// instancias avanzadas. Igual que en Reenganchados de V1, si queda una sola
// pareja y todavía hay eliminados con el reenganche sin usar, se espera en
// vez de coronar campeón antes de tiempo.
function avanzarBracketUnico(bracket, numeroGlobal, reengancheAbierto) {
  if (bracket.finalista) return bracket;

  // Igual que en avanzarDerecha: si ya estábamos "esperando rival", ese
  // ganador ya está en pendientesReenganche y no hay que recontarlo desde
  // la última ronda.
  const rondaActual = bracket.rondas[bracket.rondas.length - 1];
  const ganadores = bracket.esperando
    ? []
    : rondaActual
      ? rondaActual.llaves.map((l) => (l.bye ? l.parejaA : l.ganadorId === l.parejaA.id ? l.parejaA : l.parejaB))
      : [];

  const pendientes = bracket.pendientesReenganche;
  const llavesReenganche = [];
  let sobrante = null;
  for (let i = 0; i < pendientes.length; i += 2) {
    const a = pendientes[i];
    const b = pendientes[i + 1];
    if (b) {
      llavesReenganche.push({ id: uid(), parejaA: a, parejaB: b, ganadorId: null, bye: false });
    } else {
      sobrante = a;
    }
  }

  const poolNormal = sobrante ? [...ganadores, sobrante] : ganadores;
  const total = ganadores.length + pendientes.length;

  if (total === 0) {
    return { ...bracket, pendientesReenganche: [], esperando: false };
  }

  if (total === 1) {
    const unico = poolNormal[0] ?? ganadores[0];
    if (reengancheAbierto) {
      return { ...bracket, pendientesReenganche: [unico], esperando: true };
    }
    return { ...bracket, finalista: unico, pendientesReenganche: [], esperando: false };
  }

  const rondaNormal = armarLlaves(poolNormal, numeroGlobal);
  // Los partidos "normales" van PRIMERO en la lista: sus mesas ya se habían
  // prometido en la ronda anterior (Pasa a la Mesa X) y esa numeración no se
  // puede correr. Los de reenganchados van después, con las mesas que
  // sobran.
  // Cada llave nueva hereda el lado de su primera pareja (que ya lo traía
  // desde la Ronda 1), para que el póster de torneo se mantenga estable.
  const llavesConLado = [...rondaNormal.llaves, ...llavesReenganche].map((l) => ({
    ...l,
    lado: l.parejaA.lado || 'izquierda',
  }));
  const llaves = conMesaAsignada(llavesConLado, null);
  const nueva = { id: uid(), numeroGlobal, llaves };
  return { ...bracket, rondas: [...bracket.rondas, nueva], pendientesReenganche: [], esperando: false };
}

const LADO_INICIAL_VACIO = { rondas: [], pendientesReenganche: [], finalista: null, esperando: false };

const ESTADO_INICIAL = {
  fase: 'version', // 'version' | 'inscripcion' | 'torneo'
  version: null, // 'v1' | 'v2'
  parejas: [], // [{id, nombre, mesa, yaTuvoLibre, reengancheUsado}] durante inscripción
  maxReenganches: 1, // solo V1: hasta qué ronda (inclusive) se puede reenganchar
  rondaGlobal: 1,
  rondaUno: null, // solo V1: { id, numeroGlobal: 1, llaves } — bracket armado con las mesas
  dividido: false, // solo V1: true una vez que la Ronda 1 se dividió en Invictos / Reenganchados
  lados: { izquierda: { ...LADO_INICIAL_VACIO }, derecha: { ...LADO_INICIAL_VACIO } }, // solo V1
  bracket: { ...LADO_INICIAL_VACIO }, // solo V2: bracket único (su ronda 1 es la de mesas)
  eliminados: [], // lista ÚNICA y global: [{id, nombre, origenLado, ...}]
  final: { fase: 'primera' }, // solo V1: 'primera' | 'revancha'
  finalUnica: { fase: 'primera', ofrecerRevancha: false, perdedorId: null, ganadorId: null }, // solo V2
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

  const {
    fase,
    version,
    parejas,
    maxReenganches,
    rondaGlobal,
    rondaUno,
    dividido,
    lados,
    bracket,
    eliminados,
    final,
    finalUnica,
    campeon,
  } = estado;

  useEffect(() => {
    localStorage.setItem('torneoTruco', JSON.stringify(estado));
  }, [estado]);

  const set = (patch) => setEstado((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));

  // ---------- Selección de versión ----------

  const elegirVersion = (v) => set({ version: v, fase: 'inscripcion' });

  // ---------- Inscripción ----------

  const [nombre, setNombre] = useState('');
  const [mesa, setMesa] = useState('');
  const [errorNombre, setErrorNombre] = useState('');
  const [maxReenganchesInput, setMaxReenganchesInput] = useState(1);
  const inputNombreRef = useRef(null);

  const agregarPareja = () => {
    const limpio = nombre.trim();
    const mesaNum = parseInt(mesa, 10);

    if (!limpio) return;
    if (!Number.isInteger(mesaNum) || mesaNum <= 0) {
      setErrorNombre('Ingresá un número de mesa válido.');
      inputNombreRef.current?.focus();
      return;
    }

    const yaExisteNombre = parejas.some((p) => normalizar(p.nombre) === normalizar(limpio));
    if (yaExisteNombre) {
      setErrorNombre(`Ya hay una pareja anotada como "${limpio}". Usá otro nombre.`);
      inputNombreRef.current?.focus();
      return;
    }

    const ocupacionMesa = parejas.filter((p) => p.mesa === mesaNum).length;
    if (ocupacionMesa >= 2) {
      setErrorNombre(`La mesa ${mesaNum} ya tiene 2 parejas asignadas. Elegí otra mesa.`);
      inputNombreRef.current?.focus();
      return;
    }

    setErrorNombre('');
    set((p) => ({
      parejas: [
        ...p.parejas,
        { id: uid(), nombre: limpio, mesa: mesaNum, yaTuvoLibre: false, reengancheUsado: false },
      ],
    }));
    setNombre('');
    setMesa('');
    inputNombreRef.current?.focus();
  };

  const quitarPareja = (id) => {
    set((p) => ({ parejas: p.parejas.filter((x) => x.id !== id) }));
  };

  const mesasCompletas = [...new Set(parejas.map((p) => p.mesa))]
    .filter((m) => parejas.filter((p) => p.mesa === m).length >= 2)
    .sort((a, b) => a - b);

  const iniciarTorneo = () => {
    if (parejas.length < 2) return;
    if (version === 'v2') {
      set({
        bracket: {
          rondas: [asignarLadoRondaUno(armarRondaUnoDesdeMesas(parejas))],
          pendientesReenganche: [],
          finalista: null,
        },
        rondaGlobal: 1,
        fase: 'torneo',
        parejas: [],
        eliminados: [],
        finalUnica: { fase: 'primera', ofrecerRevancha: false, perdedorId: null, ganadorId: null },
        campeon: null,
      });
      return;
    }
    set({
      rondaUno: armarRondaUnoDesdeMesas(parejas),
      dividido: false,
      rondaGlobal: 1,
      lados: { izquierda: { ...LADO_INICIAL_VACIO }, derecha: { ...LADO_INICIAL_VACIO } },
      fase: 'torneo',
      parejas: [],
      eliminados: [],
      maxReenganches: Number.isInteger(maxReenganchesInput) ? maxReenganchesInput : 0,
      final: { fase: 'primera' },
      campeon: null,
    });
  };

  // ---------- Torneo Versión 1: acciones ----------

  const marcarGanadorRondaUno = (llaveId, ganadorId) => {
    const llave = rondaUno.llaves.find((l) => l.id === llaveId);
    if (!llave || llave.ganadorId) return;
    const perdedor = llave.parejaA.id === ganadorId ? llave.parejaB : llave.parejaA;

    set((p) => ({
      rondaUno: {
        ...p.rondaUno,
        llaves: p.rondaUno.llaves.map((l) => (l.id === llaveId ? { ...l, ganadorId } : l)),
      },
      eliminados: perdedor ? [...p.eliminados, { ...perdedor, origenLado: 'mesa' }] : p.eliminados,
    }));
  };

  // Divide la Ronda 1 ya resuelta en dos brackets: Invictos (izquierda) con
  // los ganadores, y Reenganchados (derecha) que arranca vacío a la espera
  // de que el admin re-enganche a quien perdió. El reenganche solo vale
  // durante la ronda en la que se perdió: al generar la llave nueva, quien
  // no se reenganchó a tiempo queda afuera para siempre.
  const dividirRondaUno = () => {
    const ganadores = rondaUno.llaves.map((l) =>
      l.bye ? l.parejaA : l.ganadorId === l.parejaA.id ? l.parejaA : l.parejaB
    );
    set((p) => {
      const reengancheAbiertoDespues = 2 <= p.maxReenganches;
      const derecha = avanzarDerecha(p.lados.derecha, 2, reengancheAbiertoDespues);
      return {
        lados: { izquierda: iniciarLado(ganadores, 2), derecha },
        dividido: true,
        rondaGlobal: 2,
        eliminados: [],
      };
    });
  };

  const marcarGanador = (lado, llaveId, ganadorId) => {
    const ladoState = lados[lado];
    const rondaActual = ladoState.rondas[ladoState.rondas.length - 1];
    const llave = rondaActual.llaves.find((l) => l.id === llaveId);
    if (!llave || llave.ganadorId) return;
    const perdedor = llave.parejaA.id === ganadorId ? llave.parejaB : llave.parejaA;

    set((p) => ({
      lados: {
        ...p.lados,
        [lado]: {
          ...p.lados[lado],
          rondas: p.lados[lado].rondas.map((r, idx) =>
            idx !== p.lados[lado].rondas.length - 1
              ? r
              : { ...r, llaves: r.llaves.map((l) => (l.id === llaveId ? { ...l, ganadorId } : l)) }
          ),
        },
      },
      eliminados: perdedor ? [...p.eliminados, { ...perdedor, origenLado: lado }] : p.eliminados,
    }));
  };

  // Re-engancha una pareja hacia el bracket de Reenganchados (V1). Solo
  // tiene sentido mientras la ronda actual esté dentro del tope que fijó el
  // administrador.
  const seleccionarReenganche = (pareja) => {
    const nuevoCount = (pareja.reengancheCount || 0) + 1;
    const actualizada = { ...pareja, reengancheCount: nuevoCount, reengancheTipo: `Reenganche #${nuevoCount}` };
    set((p) => ({
      eliminados: p.eliminados.filter((x) => x.id !== pareja.id),
      lados: {
        ...p.lados,
        derecha: {
          ...p.lados.derecha,
          pendientesReenganche: [...p.lados.derecha.pendientesReenganche, actualizada],
        },
      },
    }));
  };

  const cancelarReenganche = (pareja) => {
    const revertida = {
      ...pareja,
      reengancheCount: Math.max((pareja.reengancheCount || 1) - 1, 0),
      reengancheTipo: null,
    };
    set((p) => ({
      lados: {
        ...p.lados,
        derecha: {
          ...p.lados.derecha,
          pendientesReenganche: p.lados.derecha.pendientesReenganche.filter((x) => x.id !== pareja.id),
        },
      },
      eliminados: [...p.eliminados, revertida],
    }));
  };

  const vaciarEliminados = () => set({ eliminados: [] });

  // Avanza AMBOS lados a la vez a la próxima ronda global (V1). Invictos
  // siempre sigue con sus ganadores; Reenganchados arranca (si tenía
  // pendientes) o sigue con los suyos. El reenganche solo vale durante la
  // ronda en la que se perdió: al generar la llave nueva, cualquiera que
  // siga en la lista sin reenganchar queda afuera para siempre.
  const avanzarRonda = () => {
    set((p) => {
      const nuevoNumero = p.rondaGlobal + 1;
      const reengancheAbiertoDespues = nuevoNumero <= p.maxReenganches;

      let izquierda = p.lados.izquierda;
      if (!izquierda.finalista) {
        izquierda = generarRondaLado(izquierda, nuevoNumero);
      }

      const derecha = avanzarDerecha(p.lados.derecha, nuevoNumero, reengancheAbiertoDespues);

      return { lados: { izquierda, derecha }, rondaGlobal: nuevoNumero, eliminados: [] };
    });
  };

  // Gran Final (V1): si gana el invicto (izquierda), termina el torneo. Si
  // gana el reenganchado (derecha), el invicto tiene derecho a una revancha;
  // esa revancha define al campeón sin importar quién la gane.
  const marcarGanadorFinal = (ganadorId) => {
    if (campeon) return;
    set((p) => {
      const finIzq = p.lados.izquierda.finalista;
      const finDer = p.lados.derecha.finalista;
      if (p.final.fase === 'primera') {
        if (ganadorId === finIzq.id) return { campeon: finIzq };
        return { final: { fase: 'revancha' } };
      }
      return { campeon: ganadorId === finIzq.id ? finIzq : finDer };
    });
  };

  const declararCampeonSinFinal = () => set({ campeon: lados.izquierda.finalista });

  // ---------- Torneo Versión 2: acciones ----------

  // Marca ganador de una llave normal del bracket. La llave "final" (la
  // única que queda cuando solo hay 2 parejas en pie) se maneja aparte, con
  // marcarGanadorFinalUnica, porque ahí puede entrar en juego la revancha.
  const marcarGanadorBracket = (llaveId, ganadorId) => {
    const rondaActual = bracket.rondas[bracket.rondas.length - 1];
    const llave = rondaActual.llaves.find((l) => l.id === llaveId);
    if (!llave || llave.ganadorId) return;
    const perdedor = llave.parejaA.id === ganadorId ? llave.parejaB : llave.parejaA;

    set((p) => ({
      bracket: {
        ...p.bracket,
        rondas: p.bracket.rondas.map((r, idx) =>
          idx !== p.bracket.rondas.length - 1
            ? r
            : { ...r, llaves: r.llaves.map((l) => (l.id === llaveId ? { ...l, ganadorId } : l)) }
        ),
      },
      eliminados: perdedor ? [...p.eliminados, { ...perdedor, origenLado: 'bracket' }] : p.eliminados,
    }));
  };

  // Reenganche de Versión 2: cada pareja tiene una sola oportunidad para
  // todo el torneo, pero solo vale durante la ronda en la que perdió: al
  // generar la llave nueva (avanzarRondaV2), la lista de eliminados se
  // vacía y esa oportunidad se pierde para siempre.
  const seleccionarReengancheV2 = (pareja) => {
    const actualizada = { ...pareja, reengancheUsado: true, reengancheTipo: 'Reenganche' };
    set((p) => ({
      eliminados: p.eliminados.filter((x) => x.id !== pareja.id),
      bracket: { ...p.bracket, pendientesReenganche: [...p.bracket.pendientesReenganche, actualizada] },
    }));
  };

  const cancelarReengancheV2 = (pareja) => {
    const revertida = { ...pareja, reengancheUsado: false, reengancheTipo: null };
    set((p) => ({
      bracket: {
        ...p.bracket,
        pendientesReenganche: p.bracket.pendientesReenganche.filter((x) => x.id !== pareja.id),
      },
      eliminados: [...p.eliminados, revertida],
    }));
  };

  const avanzarRondaV2 = () => {
    set((p) => {
      const nuevoNumero = p.rondaGlobal + 1;
      const reengancheAbiertoV2 = p.eliminados.some((e) => !e.reengancheUsado);
      const nuevoBracket = avanzarBracketUnico(p.bracket, nuevoNumero, reengancheAbiertoV2);
      return {
        bracket: nuevoBracket,
        rondaGlobal: nuevoNumero,
        campeon: nuevoBracket.finalista ?? p.campeon,
        eliminados: [],
      };
    });
  };

  // Gran Final de Versión 2: se dispara cuando la ronda actual del bracket
  // queda con una sola llave (2 parejas en pie). Si una de las dos nunca
  // usó su reenganche y la otra sí, y pierde la que nunca se reenganchó,
  // esa pareja puede usar su reenganche (el mismo de siempre, sin bonus)
  // para forzar un partido decisivo. Si ambas llegan en igualdad de
  // condiciones (las dos ya reenganchadas, o las dos limpias), es a
  // partido único.
  const marcarGanadorFinalUnica = (ganadorId) => {
    if (campeon) return;
    set((p) => {
      const ronda = p.bracket.rondas[p.bracket.rondas.length - 1];
      const llave = ronda.llaves[0];
      if (!llave || llave.ganadorId) return {};

      const ganador = llave.parejaA.id === ganadorId ? llave.parejaA : llave.parejaB;
      const perdedor = llave.parejaA.id === ganadorId ? llave.parejaB : llave.parejaA;
      const asimetrico = !!llave.parejaA.reengancheUsado !== !!llave.parejaB.reengancheUsado;
      const perdedorPuedeRevancha = asimetrico && !perdedor.reengancheUsado;

      const bracketMarcado = {
        ...p.bracket,
        rondas: p.bracket.rondas.map((r, idx) =>
          idx !== p.bracket.rondas.length - 1 ? r : { ...r, llaves: [{ ...llave, ganadorId }] }
        ),
      };

      if (perdedorPuedeRevancha) {
        return {
          bracket: bracketMarcado,
          finalUnica: { fase: 'primera', ofrecerRevancha: true, perdedorId: perdedor.id, ganadorId: ganador.id },
        };
      }
      return { bracket: bracketMarcado, campeon: ganador };
    });
  };

  const confirmarRevanchaFinal = () => {
    set((p) => {
      const ronda = p.bracket.rondas[p.bracket.rondas.length - 1];
      const llave = ronda.llaves[0];
      const perdedorId = p.finalUnica.perdedorId;
      const marcarRevancha = (pareja) =>
        pareja.id === perdedorId ? { ...pareja, reengancheUsado: true, reengancheTipo: 'Revancha' } : pareja;

      return {
        bracket: {
          ...p.bracket,
          rondas: p.bracket.rondas.map((r, idx) =>
            idx !== p.bracket.rondas.length - 1
              ? r
              : {
                  ...r,
                  llaves: [
                    {
                      id: uid(),
                      parejaA: marcarRevancha(llave.parejaA),
                      parejaB: marcarRevancha(llave.parejaB),
                      ganadorId: null,
                      bye: false,
                    },
                  ],
                }
          ),
        },
        finalUnica: { fase: 'revancha', ofrecerRevancha: false, perdedorId: null, ganadorId: null },
      };
    });
  };

  const declinarRevanchaFinal = () => {
    set((p) => {
      const ronda = p.bracket.rondas[p.bracket.rondas.length - 1];
      const llave = ronda.llaves[0];
      const campeonPareja = llave.parejaA.id === p.finalUnica.ganadorId ? llave.parejaA : llave.parejaB;
      return {
        campeon: campeonPareja,
        finalUnica: { fase: 'primera', ofrecerRevancha: false, perdedorId: null, ganadorId: null },
      };
    });
  };

  const reiniciarTorneo = () => {
    localStorage.removeItem('torneoTruco');
    setEstado(ESTADO_INICIAL);
  };

  // ---------- Render: Selección de versión ----------

  if (fase === 'version') {
    return (
      <div className="min-h-screen bg-slate-950 text-white">
        <div className="max-w-2xl mx-auto p-6 md:p-10">
          <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-2">Torneo de Truco</p>
          <h1 className="text-4xl font-black mb-8 tracking-tight">Elegí la versión de llaves</h1>

          <div className="grid gap-4">
            <button
              onClick={() => elegirVersion('v1')}
              className="text-left border border-slate-800 hover:border-amber-400 bg-slate-900/50 rounded-lg p-6 transition"
            >
              <p className="text-amber-400 font-black uppercase tracking-wide mb-2">Versión 1</p>
              <p className="text-slate-300 text-sm">
                Invictos vs. Reenganchados: dos brackets independientes que se cruzan en la Gran Final. El
                administrador fija hasta qué ronda se puede reenganchar. Si gana el reenganchado en la final, el
                invicto tiene revancha.
              </p>
            </button>

            <button
              onClick={() => elegirVersion('v2')}
              className="text-left border border-slate-800 hover:border-amber-400 bg-slate-900/50 rounded-lg p-6 transition"
            >
              <p className="text-amber-400 font-black uppercase tracking-wide mb-2">Versión 2</p>
              <p className="text-slate-300 text-sm">
                Bracket único: todas las parejas tienen una sola oportunidad de reenganche, usable en cualquier
                momento del torneo. Se prioriza cruzar reenganchado con reenganchado; solo en instancias avanzadas se
                cruza con una pareja limpia.
              </p>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Render: Inscripción ----------

  if (fase === 'inscripcion') {
    return (
      <div className="min-h-screen bg-slate-950 text-white">
        <div className="max-w-2xl mx-auto p-6 md:p-10">
          <div className="flex items-center justify-between mb-2">
            <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase">
              Torneo de Truco · {version === 'v2' ? 'Versión 2' : 'Versión 1'}
            </p>
            <button
              onClick={() => set({ fase: 'version' })}
              className="text-slate-500 hover:text-amber-400 text-xs uppercase font-bold"
            >
              ‹ Cambiar versión
            </button>
          </div>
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
                ref={inputNombreRef}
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
              <input
                className={`w-28 bg-slate-900 border outline-none rounded-md p-3 text-white placeholder:text-slate-500
                  ${errorNombre ? 'border-red-500' : 'border-slate-700 focus:border-amber-400'}`}
                value={mesa}
                onChange={(e) => {
                  setMesa(e.target.value.replace(/[^0-9]/g, ''));
                  if (errorNombre) setErrorNombre('');
                }}
                placeholder="Mesa"
                inputMode="numeric"
              />
              <button className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold px-5 rounded-md transition">
                Agregar
              </button>
            </div>
          </form>
          {errorNombre && <p className="text-red-400 text-xs mb-4">{errorNombre}</p>}
          {!errorNombre && <div className="mb-4" />}

          {mesasCompletas.length > 0 && (
            <p className="text-slate-500 text-xs mb-4">Mesas completas (2/2): {mesasCompletas.join(', ')}</p>
          )}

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
                  <span className="text-slate-500 text-xs ml-2">(Mesa {p.mesa})</span>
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

          {version === 'v1' && (
            <div className="mb-8 border border-slate-800 rounded-md p-4 bg-slate-900/40">
              <label className="block text-slate-400 text-sm font-bold uppercase tracking-wider mb-2">
                Reenganches máximos (hasta qué ronda, inclusive)
              </label>
              <input
                type="number"
                min="0"
                value={maxReenganchesInput}
                onChange={(e) => setMaxReenganchesInput(Math.max(0, parseInt(e.target.value, 10) || 0))}
                className="w-32 bg-slate-900 border border-slate-700 focus:border-amber-400 outline-none rounded-md p-2 text-white"
              />
              <p className="text-slate-600 text-xs mt-2">
                Ej: si ponés 3, se puede reenganchar hasta la ronda 3 inclusive. Desde la ronda 4 nadie puede
                reengancharse más.
              </p>
            </div>
          )}

          {version === 'v2' && (
            <div className="mb-8 border border-slate-800 rounded-md p-4 bg-slate-900/40">
              <p className="text-slate-400 text-xs">
                En Versión 2 cada pareja tiene una sola oportunidad de reenganche, usable en cualquier momento del
                torneo. No hace falta configurar nada más.
              </p>
            </div>
          )}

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

  // ---------- Render: Torneo ----------

  // Red de seguridad: si hay un torneo guardado de una versión vieja de la
  // app (sin los datos que necesita la versión actual del código), evitamos
  // romper la pantalla y ofrecemos reiniciar en vez de crashear.
  if (version === 'v2' ? !bracket.rondas.length : !rondaUno) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-10">
        <div className="text-center max-w-md">
          <p className="text-slate-300 mb-4">
            Hay un torneo guardado con datos incompletos (probablemente de una versión anterior de la app). Hay que
            reiniciarlo para seguir.
          </p>
          <button
            onClick={reiniciarTorneo}
            className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wide text-sm px-6 py-3 rounded-md"
          >
            Reiniciar Torneo
          </button>
        </div>
      </div>
    );
  }

  if (version === 'v2') {
    const rondaActualBracket = bracket.rondas[bracket.rondas.length - 1];
    // La ronda actual pasa a ser "la Gran Final" en cuanto queda con una
    // sola llave (2 parejas en pie): esa se maneja aparte, con revancha.
    const rondaFinalUnica =
      rondaActualBracket && rondaActualBracket.llaves.length === 1 && !bracket.finalista ? rondaActualBracket : null;
    const llaveFinal = rondaFinalUnica ? rondaFinalUnica.llaves[0] : null;

    // Vista previa de mesa para quienes están esperando en "pendientes de
    // reenganche": simula (sin confirmar nada) cómo quedaría la ronda si se
    // generara ahora mismo, reusando la misma función que arma la ronda de
    // verdad, para que la vista previa nunca se desincronice del resultado real.
    const previewBracket =
      bracket.pendientesReenganche.length > 0 ? avanzarBracketUnico(bracket, rondaGlobal + 1, true) : null;
    const rondaPreviewBracket =
      previewBracket && previewBracket.rondas.length > bracket.rondas.length
        ? previewBracket.rondas[previewBracket.rondas.length - 1]
        : null;
    const mesaPendienteBracket = (parejaId) => mesaDeParejaEnRonda(rondaPreviewBracket, parejaId);

    const bracketCompleto = rondaActualBracket ? rondaActualBracket.llaves.every((l) => l.ganadorId) : true;
    const puedeAvanzarV2 = !campeon && !bracket.finalista && !rondaFinalUnica && bracketCompleto;

    // Layout tipo "póster de torneo": cada pareja quedó adscripta a un lado
    // desde la Ronda 1 (asignarLadoRondaUno) y lo conserva aunque se
    // reenganche, así que cada ronda se parte en sus llaves de la mitad
    // izquierda y las de la mitad derecha, y ambas mitades convergen en la
    // Gran Final centrada. Sigue siendo UN solo bracket por dentro.
    const rondasSinFinal = rondaFinalUnica ? bracket.rondas.slice(0, -1) : bracket.rondas;
    const rondaJugableId = !bracket.finalista && !rondaFinalUnica && rondaActualBracket ? rondaActualBracket.id : null;
    const rondasPorLado = rondasSinFinal.map((ronda) => {
      const llavesConMesa = conProximaMesa(ronda.llaves, null);
      return {
        ronda,
        izq: llavesConMesa.filter((l) => l.lado !== 'derecha'),
        der: llavesConMesa.filter((l) => l.lado === 'derecha'),
      };
    });

    const nombrePerdedorFinal =
      finalUnica.ofrecerRevancha && llaveFinal
        ? (llaveFinal.parejaA.id === finalUnica.perdedorId ? llaveFinal.parejaA : llaveFinal.parejaB).nombre
        : null;

    return (
      <div className="min-h-screen bg-slate-950 text-white">
        <div className="max-w-full p-6 md:p-10">
          <div className="flex items-center justify-between mb-8">
            <div>
              <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-1">
                Torneo de Truco · Versión 2
              </p>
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

          <div className="flex justify-center items-stretch gap-6 md:gap-10 overflow-x-auto pb-6">
            <div className="flex items-stretch gap-6 md:gap-10">
              {rondasPorLado.map(
                ({ ronda, izq }) =>
                  izq.length > 0 && (
                    <RoundColumn
                      key={`${ronda.id}-izq`}
                      nombre={nombreRonda(ronda)}
                      llaves={izq}
                      jugable={ronda.id === rondaJugableId}
                      onElegir={marcarGanadorBracket}
                    />
                  )
              )}
            </div>

            <div className="flex flex-col items-center justify-center px-4 md:px-10 min-w-[240px]">
              <div className="text-5xl mb-3">🏆</div>
              <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-4">
                {campeon ? 'Campeón' : 'Gran Final'}
              </p>
              {llaveFinal ? (
                <div className="w-full max-w-[240px]">
                  {finalUnica.ofrecerRevancha ? (
                    <div className="border border-cyan-400/40 bg-cyan-400/10 rounded-md p-4 text-center">
                      <p className="text-cyan-300 text-xs mb-3">
                        {nombrePerdedorFinal} nunca se reenganchó y todavía tiene su oportunidad disponible: puede
                        usarla para forzar un partido decisivo.
                      </p>
                      <div className="flex flex-col gap-2">
                        <button
                          onClick={confirmarRevanchaFinal}
                          className="bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-black uppercase tracking-wide text-xs px-4 py-2 rounded-md"
                        >
                          Usar reenganche (revancha)
                        </button>
                        <button
                          onClick={declinarRevanchaFinal}
                          className="bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold uppercase tracking-wide text-xs px-4 py-2 rounded-md"
                        >
                          No reengancha, confirmar campeón
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {finalUnica.fase === 'revancha' && !campeon && (
                        <p className="text-cyan-300 text-xs mb-3 text-center">¡Partido decisivo de la revancha!</p>
                      )}
                      <LlaveCard llave={llaveFinal} jugable={!campeon} onElegir={marcarGanadorFinalUnica} />
                    </>
                  )}
                </div>
              ) : (
                <p className="text-slate-600 text-xs text-center max-w-[200px]">
                  Cuando queden dos parejas en pie, la Gran Final se arma acá.
                </p>
              )}
            </div>

            <div className="flex items-stretch gap-6 md:gap-10 flex-row-reverse">
              {rondasPorLado.map(
                ({ ronda, der }) =>
                  der.length > 0 && (
                    <RoundColumn
                      key={`${ronda.id}-der`}
                      nombre={nombreRonda(ronda)}
                      llaves={der}
                      jugable={ronda.id === rondaJugableId}
                      onElegir={marcarGanadorBracket}
                    />
                  )
              )}
            </div>
          </div>

          {!campeon && !rondaFinalUnica && (
            <div className="mt-6 flex flex-col items-center gap-2">
              {!puedeAvanzarV2 && (
                <p className="text-slate-600 text-xs">Definí todos los partidos de la ronda actual.</p>
              )}
              {puedeAvanzarV2 && eliminados.length > 0 && (
                <p className="text-slate-600 text-xs">
                  Quedan {eliminados.length} pareja(s) sin reenganchar — al generar la ronda, pierden esa
                  oportunidad.
                </p>
              )}
              <button
                disabled={!puedeAvanzarV2}
                onClick={avanzarRondaV2}
                className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wide text-sm px-6 py-3 rounded-md
                  disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed"
              >
                Generar Próxima Ronda (Ronda {rondaGlobal + 1})
              </button>
            </div>
          )}

          <div className="mt-10 max-w-xl mx-auto">
            <PanelLado
              titulo="Torneo"
              ladoState={bracket}
              onCancelarReenganche={cancelarReengancheV2}
              mesaDePendiente={mesaPendienteBracket}
            />
          </div>

          <EliminadosPanel
            eliminados={eliminados}
            puedeReenganchar={(p) => !campeon && !p.reengancheUsado}
            onReenganchar={seleccionarReengancheV2}
            origenLabel={(o) => ({ mesa: 'Mesa', bracket: 'Torneo' }[o] || o)}
            onVaciar={vaciarEliminados}
            notaCierre="El reenganche solo vale durante la ronda en la que perdiste: al generar la próxima ronda, se pierde."
          />
        </div>
      </div>
    );
  }

  // ---------- Render: Torneo Versión 1 ----------

  const finalistaIzq = lados.izquierda.finalista;
  const finalistaDer = lados.derecha.finalista;
  const hayFinal = !!(finalistaIzq && finalistaDer);

  const rondaUnoCompleta = rondaUno.llaves.every((l) => l.ganadorId);

  const rondaActualIzq = lados.izquierda.rondas[lados.izquierda.rondas.length - 1];
  const rondaActualDer = lados.derecha.rondas[lados.derecha.rondas.length - 1];
  const izqLista = !!finalistaIzq || (rondaActualIzq ? rondaActualIzq.llaves.every((l) => l.ganadorId) : true);
  const derLista = !!finalistaDer || (rondaActualDer ? rondaActualDer.llaves.every((l) => l.ganadorId) : true);
  const puedeAvanzar = dividido && !hayFinal && !campeon && izqLista && derLista;

  const reengancheAbierto = rondaGlobal <= maxReenganches;

  // Vista previa de mesa para quienes están esperando ser reenganchados:
  // simula (sin confirmar nada) cómo quedaría Reenganchados si la ronda se
  // generara ahora mismo, reusando la misma función real.
  const previewDerecha =
    lados.derecha.pendientesReenganche.length > 0 ? avanzarDerecha(lados.derecha, rondaGlobal + 1, true) : null;
  const rondaPreviewDerecha =
    previewDerecha && previewDerecha.rondas.length > lados.derecha.rondas.length
      ? previewDerecha.rondas[previewDerecha.rondas.length - 1]
      : null;
  const mesaPendienteDerecha = (parejaId) => mesaDeParejaEnRonda(rondaPreviewDerecha, parejaId);

  const nadieSeVaAReenganchar =
    dividido &&
    !campeon &&
    !!finalistaIzq &&
    !finalistaDer &&
    lados.derecha.rondas.length === 0 &&
    lados.derecha.pendientesReenganche.length === 0 &&
    !reengancheAbierto;

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <div className="max-w-full p-6 md:p-10">
        <div className="flex items-center justify-between mb-8">
          <div>
            <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-1">
              Torneo de Truco · Versión 1
            </p>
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

        {nadieSeVaAReenganchar && (
          <div className="mb-10 border border-amber-400/30 rounded-lg p-6 text-center bg-slate-900/40">
            <p className="text-slate-300 text-sm mb-3">
              Nadie se reenganchó y ya se cerró la ventana de reenganches. {finalistaIzq.nombre} queda como único
              finalista.
            </p>
            <button
              onClick={declararCampeonSinFinal}
              className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wide text-sm px-6 py-3 rounded-md"
            >
              Declarar Campeón
            </button>
          </div>
        )}

        {/* Bracket: Ronda 1 (mesas) + Invictos + Final + Reenganchados */}
        <div className="flex justify-center items-stretch gap-6 md:gap-10 overflow-x-auto pb-6">
          <RoundColumn
            nombre="Ronda 1 (Mesas)"
            llaves={conProximaMesa(rondaUno.llaves, 'impar')}
            jugable={!dividido}
            onElegir={marcarGanadorRondaUno}
            mensajeFinal="Pasa a la Gran Final"
          />

          <div className="flex items-stretch gap-6 md:gap-10">
            {lados.izquierda.rondas.map((ronda, idx) => (
              <RoundColumn
                key={ronda.id}
                nombre={nombreRonda(ronda)}
                llaves={conProximaMesa(ronda.llaves, 'impar')}
                jugable={!finalistaIzq && idx === lados.izquierda.rondas.length - 1}
                onElegir={(llaveId, ganadorId) => marcarGanador('izquierda', llaveId, ganadorId)}
                mensajeFinal="Pasa a la Gran Final"
              />
            ))}
          </div>

          <div className="flex flex-col items-center justify-center px-4 md:px-10 min-w-[240px]">
            <div className="text-5xl mb-3">🏆</div>
            <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-4">
              {campeon ? 'Campeón' : 'Gran Final'}
            </p>
            {hayFinal ? (
              <div className="w-full max-w-[240px]">
                {final.fase === 'revancha' && !campeon && (
                  <p className="text-cyan-300 text-xs mb-3 text-center">
                    {finalistaDer.nombre} ganó el primer partido. ¡Va la revancha, partido decisivo!
                  </p>
                )}
                <LlaveCard
                  llave={{
                    id: `final-${final.fase}`,
                    parejaA: finalistaIzq,
                    parejaB: finalistaDer,
                    ganadorId: campeon?.id ?? null,
                    bye: false,
                  }}
                  jugable={!campeon}
                  onElegir={marcarGanadorFinal}
                />
              </div>
            ) : (
              <p className="text-slate-600 text-xs text-center max-w-[200px]">
                Cuando lleguen los dos finalistas, la llave se arma acá.
              </p>
            )}
          </div>

          <div className="flex items-stretch gap-6 md:gap-10 flex-row-reverse">
            {lados.derecha.rondas.map((ronda, idx) => (
              <RoundColumn
                key={ronda.id}
                nombre={nombreRonda(ronda)}
                llaves={conProximaMesa(ronda.llaves, 'par')}
                jugable={!finalistaDer && idx === lados.derecha.rondas.length - 1}
                onElegir={(llaveId, ganadorId) => marcarGanador('derecha', llaveId, ganadorId)}
                mensajeFinal="Pasa a la Gran Final"
              />
            ))}
          </div>
        </div>

        {/* Control de avance: dividir Ronda 1, o generar próxima ronda global */}
        {!dividido && (
          <div className="mt-6 flex flex-col items-center gap-2">
            {!rondaUnoCompleta && <p className="text-slate-600 text-xs">Definí todos los partidos de la Ronda 1.</p>}
            {rondaUnoCompleta && eliminados.length > 0 && (
              <p className="text-slate-600 text-xs">
                Quedan {eliminados.length} pareja(s) sin reenganchar — al dividir, pierden esa oportunidad.
              </p>
            )}
            <button
              disabled={!rondaUnoCompleta}
              onClick={dividirRondaUno}
              className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wide text-sm px-6 py-3 rounded-md
                disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed"
            >
              Dividir en Invictos y Reenganchados
            </button>
          </div>
        )}

        {dividido && !hayFinal && !campeon && (
          <div className="mt-6 flex flex-col items-center gap-2">
            {!puedeAvanzar && <p className="text-slate-600 text-xs">Definí todos los partidos de la ronda actual.</p>}
            {puedeAvanzar && eliminados.length > 0 && (
              <p className="text-slate-600 text-xs">
                Quedan {eliminados.length} pareja(s) sin reenganchar — al generar la ronda, pierden esa oportunidad.
              </p>
            )}
            <button
              disabled={!puedeAvanzar}
              onClick={avanzarRonda}
              className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wide text-sm px-6 py-3 rounded-md
                disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed"
            >
              Generar Próxima Ronda (Ronda {rondaGlobal + 1})
            </button>
          </div>
        )}

        {/* Estado por lado + reenganches en espera de arrancar/cruzarse */}
        {dividido && (
          <div className="mt-10 grid md:grid-cols-2 gap-6">
            <PanelLado titulo="Invictos" ladoState={lados.izquierda} />
            <PanelLado
              titulo="Reenganchados"
              ladoState={lados.derecha}
              onCancelarReenganche={cancelarReenganche}
              mesaDePendiente={mesaPendienteDerecha}
            />
          </div>
        )}

        <EliminadosPanel
          eliminados={eliminados}
          puedeReenganchar={() => !campeon && reengancheAbierto}
          onReenganchar={seleccionarReenganche}
          origenLabel={(o) => ({ mesa: 'Mesa', izquierda: 'Invictos', derecha: 'Reenganchados' }[o] || o)}
          onVaciar={vaciarEliminados}
          notaCierre={!reengancheAbierto ? `Ventana de reenganches cerrada (tope: ronda ${maxReenganches}).` : null}
        />
      </div>
    </div>
  );
}

// ---------- Panel de estado de un lado (invictos / reenganchados / bracket único) ----------

function PanelLado({ titulo, ladoState, onCancelarReenganche, mesaDePendiente }) {
  const { rondas, pendientesReenganche, finalista, esperando } = ladoState;
  const rondaActual = rondas[rondas.length - 1];
  const completa = rondaActual ? rondaActual.llaves.every((l) => l.ganadorId) : true;

  return (
    <div className="bg-slate-900/40 border border-slate-800 rounded-lg p-5">
      <h3 className="text-amber-400 font-bold uppercase text-sm tracking-wider mb-4">{titulo}</h3>

      {finalista ? (
        <p className="text-cyan-300 text-sm">
          Finalista definido: <span className="font-bold">{finalista.nombre}</span>
        </p>
      ) : esperando ? (
        <p className="text-slate-500 text-xs mb-2">Esperando que se sume otra pareja reenganchada para cruzar.</p>
      ) : (
        <p className="text-slate-500 text-xs mb-2">
          {rondas.length === 0
            ? 'Todavía no arrancó este lado.'
            : completa
              ? 'Ronda completa.'
              : 'Hay partidos sin definir.'}
        </p>
      )}

      {!finalista && pendientesReenganche.length > 0 && (
        <ul className="flex flex-wrap gap-2 mt-2">
          {pendientesReenganche.map((p) => {
            const mesa = mesaDePendiente ? mesaDePendiente(p.id) : null;
            return (
              <li
                key={p.id}
                className="bg-cyan-400/10 border border-cyan-400/40 text-cyan-300 text-xs px-3 py-1 rounded-full flex items-center gap-2"
              >
                {p.nombre}
                <span className="text-[9px] uppercase font-bold opacity-70">{p.reengancheTipo}</span>
                <span className="text-[9px] font-bold text-amber-300">
                  {mesa ? `→ Mesa ${mesa}` : 'Esperando compañero'}
                </span>
                {onCancelarReenganche && (
                  <button onClick={() => onCancelarReenganche(p)} className="text-cyan-500 hover:text-red-400">
                    ✕
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ---------- Panel de eliminados (compartido entre versiones) ----------

function EliminadosPanel({ eliminados, puedeReenganchar, onReenganchar, origenLabel, onVaciar, notaCierre }) {
  return (
    <div className="mt-6 border-t border-slate-800 pt-6">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-bold text-red-400 uppercase text-sm tracking-wider">
          Parejas Eliminadas ({eliminados.length})
        </h2>
        {eliminados.length > 0 && (
          <button
            onClick={onVaciar}
            className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-md uppercase font-bold"
          >
            Vaciar lista
          </button>
        )}
      </div>
      {notaCierre && <p className="text-slate-600 text-xs mb-3">{notaCierre}</p>}
      <ul className="flex flex-wrap gap-2">
        {eliminados.length === 0 && <li className="text-slate-600 text-sm">No hay parejas eliminadas.</li>}
        {eliminados.map((p) => (
          <li
            key={p.id}
            className="bg-slate-900 border border-slate-800 text-slate-300 text-sm px-3 py-1.5 rounded-full flex items-center gap-2"
          >
            {p.nombre}
            <span className="text-[9px] text-slate-600 uppercase">({origenLabel(p.origenLado)})</span>
            {p.reengancheCount > 0 && (
              <span className="text-[9px] text-slate-500 font-bold">(x{p.reengancheCount})</span>
            )}
            {puedeReenganchar(p) ? (
              <button
                onClick={() => onReenganchar(p)}
                className="text-[9px] bg-amber-400 text-slate-950 font-bold uppercase px-2 py-0.5 rounded-full hover:bg-amber-300"
              >
                Reenganchar
              </button>
            ) : (
              <span className="text-[9px] text-slate-600 uppercase font-bold">Eliminado</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- Columna de una ronda ----------

function RoundColumn({ nombre, llaves, jugable, onElegir, mensajeFinal }) {
  if (!llaves || llaves.length === 0) return null;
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
            proximaMesa={llave._proximaMesa ?? null}
            mensajeFinal={llaves.length === 1 ? mensajeFinal : null}
          />
        ))}
      </div>
    </div>
  );
}

// ---------- Tarjeta de una llave ----------

function LlaveCard({ llave, jugable, onElegir, proximaMesa, mensajeFinal }) {
  const { parejaA, parejaB, ganadorId, bye, mesa, mesaA, mesaB } = llave;
  const mesaLabel = mesa ? `Mesa ${mesa}` : null;
  const carteCruce = mesaA && mesaB ? `Se juntaron las parejas de la mesa ${mesaA} y la mesa ${mesaB}` : null;
  const siguienteMsg = !ganadorId
    ? null
    : mensajeFinal
      ? mensajeFinal
      : proximaMesa != null
        ? `Pasa a la Mesa ${proximaMesa}`
        : null;

  if (bye) {
    return (
      <div className="border border-slate-800 bg-slate-900/50 rounded-md p-4">
        <p className="font-semibold text-slate-200">{parejaA.nombre}</p>
        <div className="flex items-center gap-2 mt-1">
          <p className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">Libre (bye)</p>
          {mesaLabel && <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">{mesaLabel}</p>}
          {parejaA.reengancheTipo && (
            <p className="text-[10px] uppercase font-bold text-cyan-400 tracking-wider">{parejaA.reengancheTipo}</p>
          )}
        </div>
        {siguienteMsg && <p className="text-[10px] uppercase font-bold text-amber-300 tracking-wider mt-1">{siguienteMsg}</p>}
      </div>
    );
  }

  return (
    <div className="border border-slate-800 bg-slate-900/50 rounded-md overflow-hidden">
      {mesaLabel && <p className="text-[9px] uppercase font-bold text-slate-500 tracking-wider px-3 pt-2">{mesaLabel}</p>}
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
      {carteCruce && (
        <p className="text-sm font-bold text-cyan-300 bg-cyan-400/10 border-t border-cyan-400/30 px-3 py-2 text-center">
          {carteCruce}
        </p>
      )}
      {siguienteMsg && (
        <p className="text-xs font-bold text-amber-300 bg-amber-400/10 border-t border-amber-400/30 px-3 py-2 text-center">
          {siguienteMsg}
        </p>
      )}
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
