const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { getConnection, sql } = require("../database/connection");

const router = express.Router();

// ✅ MULTER (mantener)
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadPath = path.join(__dirname, "../../images/asistencias");
    if (!fs.existsSync(uploadPath))
      fs.mkdirSync(uploadPath, { recursive: true });
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    const uniqueName = `asistencia-${Date.now()}-${Math.round(
      Math.random() * 1e9
    )}.jpg`;
    cb(null, uniqueName);
  },
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// ✅ FECHA PERÚ
function obtenerFechaPeru() {
  const ahora = new Date();
  return ahora.toLocaleDateString("en-CA", { timeZone: "America/Lima" });
}

// ✅ ENDPOINT CORREGIDO PARA PROCESAR FOTO (BASE64)
router.post("/procesar-foto", async (req, res) => {
  try {
    const { fotoData, tipo, empleadoId } = req.body;

    console.log("📸 Procesando foto - Datos recibidos:", {
      tieneFotoData: !!fotoData,
      tipo: tipo,
      empleadoId: empleadoId,
      longitudFotoData: fotoData ? fotoData.length : 0,
    });

    // ✅ VALIDACIÓN MEJORADA
    if (!fotoData || !tipo || !empleadoId) {
      console.error("❌ Datos incompletos:", {
        fotoData: !!fotoData,
        tipo,
        empleadoId,
      });
      return res.status(400).json({
        success: false,
        message:
          "Datos de foto incompletos: fotoData, tipo y empleadoId son requeridos",
      });
    }

    // ✅ VERIFICAR Y CREAR CARPETA
    const uploadPath = path.join(__dirname, "../../images/asistencias");
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
      console.log("✅ Carpeta creada:", uploadPath);
    }

    // ✅ VERIFICAR QUE ES UN DATA URL VÁLIDO
    if (!fotoData.startsWith("data:image/")) {
      console.error(
        "❌ Formato de foto inválido, no es data URL:",
        fotoData.substring(0, 50)
      );
      return res.status(400).json({
        success: false,
        message: "Formato de foto inválido. Debe ser data URL.",
      });
    }

    try {
      // Convertir DataURL a buffer
      const matches = fotoData.match(
        /^data:image\/([A-Za-z-+\/]+);base64,(.+)$/
      );

      if (!matches || matches.length !== 3) {
        console.error("❌ No se pudo parsear el data URL");
        return res.status(400).json({
          success: false,
          message: "Formato de data URL inválido",
        });
      }

      const imageType = matches[1]; // jpeg, png, etc.
      const base64Data = matches[2];

      console.log("🔍 Tipo de imagen detectado:", imageType);

      const buffer = Buffer.from(base64Data, "base64");

      // Validar que el buffer no esté vacío
      if (buffer.length === 0) {
        console.error("❌ Buffer de imagen vacío");
        return res.status(400).json({
          success: false,
          message: "La imagen está vacía",
        });
      }

      // Generar nombre de archivo
      const fileName = `asistencia-${tipo}-${empleadoId}-${Date.now()}.jpg`;
      const filePath = path.join(uploadPath, fileName);

      console.log(
        "📁 Guardando foto en:",
        filePath,
        "Tamaño:",
        buffer.length,
        "bytes"
      );

      // Guardar archivo
      fs.writeFileSync(filePath, buffer);

      console.log("✅ Foto guardada exitosamente");

      res.json({
        success: true,
        fotoPath: `images/asistencias/${fileName}`,
        message: "Foto procesada correctamente",
      });
    } catch (parseError) {
      console.error("❌ Error procesando data URL:", parseError);
      return res.status(400).json({
        success: false,
        message: "Error procesando la foto: " + parseError.message,
      });
    }
  } catch (error) {
    console.error("❌ Error general procesando foto:", error);
    res.status(500).json({
      success: false,
      message: "Error interno del servidor: " + error.message,
    });
  }
});

// Registrar entrada (CORREGIDO)
router.post("/entrada", async (req, res) => {
  let pool;
  try {
    const { empleadoId, fotoPath, latitudEntrada, longitudEntrada } = req.body;

    console.log("📥 ENTRADA - Datos recibidos:", req.body); // ← DEBUG

    if (!empleadoId) {
      return res
        .status(400)
        .json({ success: false, message: "ID de empleado requerido" });
    }

    pool = await getConnection();
    const fechaHoy = obtenerFechaPeru();

    // Verificar registro existente
    const registroExistente = await pool
      .request()
      .input("empleadoId", sql.Int, empleadoId)
      .input("fecha", sql.Date, fechaHoy)
      .query(
        "SELECT * FROM Asistencias WHERE EmpleadoID = @empleadoId AND Fecha = @fecha"
      );

    if (registroExistente.recordset.length > 0) {
      return res
        .status(400)
        .json({ success: false, message: "Ya registró entrada hoy" });
    }

    // ✅ INSERT SIMPLE SIN VALIDACIÓN HORARIO (temporal)
    const result = await pool
      .request()
      .input("empleadoId", sql.Int, empleadoId)
      .input("fecha", sql.Date, fechaHoy)
      .input("horaEntrada", sql.DateTime, new Date())
      .input("fotoEntrada", sql.VarChar(255), fotoPath || null)
      .input("latitudEntrada", sql.Decimal(10, 8), latitudEntrada || null)
      .input("longitudEntrada", sql.Decimal(10, 8), longitudEntrada || null)
      .input("estado", sql.VarChar(20), "Presente").query(`
        INSERT INTO Asistencias (EmpleadoID, Fecha, HoraEntrada, FotoEntrada, LatitudEntrada, LongitudEntrada, Estado)
        VALUES (@empleadoId, @fecha, @horaEntrada, @fotoEntrada, @latitudEntrada, @longitudEntrada, @estado)
      `);

    console.log("✅ ENTRADA GUARDADA:", result.rowsAffected); // ← DEBUG

    res.json({
      success: true,
      message: "Entrada registrada exitosamente",
      asistencia: { EmpleadoID: empleadoId, Fecha: fechaHoy },
    });
  } catch (error) {
    console.error("❌ ERROR ENTRADA:", error);
    res.status(500).json({ success: false, message: error.message });
  } 
});

// ✅ ENDPOINT CORREGIDO: Mantener estado "Tardanza"
router.post("/salida", async (req, res) => {
  let pool;
  try {
    const { empleadoId, fotoSalida, latitudSalida, longitudSalida } = req.body;

    if (!empleadoId) {
      return res.status(400).json({
        success: false,
        message: "ID de empleado es requerido",
      });
    }

    const fechaHoy = obtenerFechaPeru();
    const horaActual = new Date();

    pool = await getConnection();

    // Verificar si existe registro de entrada para hoy
    const registroExistente = await pool
      .request()
      .input("empleadoId", sql.Int, empleadoId)
      .input("fecha", sql.Date, fechaHoy)
      .query(
        "SELECT * FROM Asistencias WHERE EmpleadoID = @empleadoId AND Fecha = @fecha"
      );

    if (registroExistente.recordset.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No se encontró registro de entrada para hoy",
      });
    }

    if (registroExistente.recordset[0].HoraSalida) {
      return res.status(400).json({
        success: false,
        message: "Ya se registró la salida para hoy",
      });
    }

    // ✅ CORREGIDO: Mantener estado original
    const estadoActual = registroExistente.recordset[0].Estado;
    let estadoFinal = estadoActual; // Mantener el mismo estado

    // Solo cambiar a "Completado" si era "Presente"
    if (estadoActual === "Presente") {
      estadoFinal = "Completado";
    }

    // Actualizar registro con salida
    const result = await pool
      .request()
      .input("empleadoId", sql.Int, empleadoId)
      .input("fecha", sql.Date, fechaHoy)
      .input("horaSalida", sql.DateTime, horaActual)
      .input("fotoSalida", sql.VarChar(255), fotoSalida)
      .input("latitudSalida", sql.Decimal(10, 8), latitudSalida)
      .input("longitudSalida", sql.Decimal(10, 8), longitudSalida)
      .input("estado", sql.VarChar(20), estadoFinal).query(`
                UPDATE Asistencias 
                SET HoraSalida = @horaSalida,
                    FotoSalida = @fotoSalida,
                    LatitudSalida = @latitudSalida,
                    LongitudSalida = @longitudSalida,
                    Estado = @estado
                WHERE EmpleadoID = @empleadoId AND Fecha = @fecha
            `);

    res.json({
      success: true,
      message: `Salida registrada exitosamente - Estado: ${estadoFinal}`,
      horaSalida: horaActual,
      estado: estadoFinal,
    });
  } catch (error) {
    console.error("Error registrando salida:", error);
    res.status(500).json({
      success: false,
      message: "Error registrando salida",
    });
  }
});

// ✅ ENDPOINT CORREGIDO: Validar horario con márgenes de 10 minutos
router.post("/validar-horario/:empleadoId", async (req, res) => {
  try {
    const { empleadoId } = req.params;
    const { tipo } = req.body;

    console.log(
      `🔍 Validando horario para empleado: ${empleadoId}, tipo: ${tipo}`
    );

    const fechaActual = obtenerFechaPeru();
    const horaActual = new Date();
    const diaSemanaJS = horaActual.getDay();
    const diaSemanaBD = diaSemanaJS === 0 ? 7 : diaSemanaJS;

    const pool = await getConnection();

    // Consultar horario del empleado para hoy
    // ✅ CONSULTA MEJORADA: Validar por día Y por fecha actual
    const horarioQuery = `
    SELECT he.HoraEntrada, he.HoraSalida, he.Activo,
           e.FechaInicioTurno, e.FechaFinTurno
    FROM HorariosEmpleados he
    INNER JOIN Empleados e ON he.EmpleadoID = e.EmpleadoID
    WHERE he.EmpleadoID = @empleadoId 
      AND he.DiaSemana = @diaSemanaBD 
      AND he.Activo = 1
      AND e.Activo = 1
      AND (e.FechaInicioTurno IS NULL OR e.FechaInicioTurno <= @fechaActual)
      AND (e.FechaFinTurno IS NULL OR e.FechaFinTurno >= @fechaActual)
`;

    // Ejecutar con fecha actual
    const result = await pool
      .request()
      .input("empleadoId", sql.Int, empleadoId)
      .input("diaSemanaBD", sql.Int, diaSemanaBD)
      .input("fechaActual", sql.Date, fechaActual)
      .query(horarioQuery);

    // ✅ SI NO TIENE TURNO HOY
    if (result.recordset.length === 0) {
      return res.json({
        advertencia:
          "⚠️ Hoy no tienes turno programado. ¿Deseas registrar igualmente?",
        tieneTurno: false,
        tipoAdvertencia: "NO_TURNO",
      });
    }

    const horario = result.recordset[0];

    if (!horario.HoraEntrada || !horario.HoraSalida) {
      return res.json({
        advertencia: "El horario no está configurado correctamente.",
        tieneTurno: true,
        tipoAdvertencia: "HORARIO_INVALIDO",
      });
    }

    // Convertir hora de entrada
    const horaEntradaStr = horario.HoraEntrada.toTimeString().split(" ")[0];
    const [horaEntradaH, horaEntradaM] = horaEntradaStr.split(":").map(Number);
    // ✅ CORREGIR: Manejar correctamente horas mayores a 23
    let horaEntradaHCorregida = horaEntradaH + 5;
    if (horaEntradaHCorregida >= 24) {
      horaEntradaHCorregida = horaEntradaHCorregida - 24;
    }

    const horaEntradaObj = new Date();
    horaEntradaObj.setHours(horaEntradaHCorregida, horaEntradaM, 0, 0);

    // ✅ MÁRGENES CORREGIDOS: 10 minutos antes, 15 minutos después
    const margenAntesEntrada = new Date(
      horaEntradaObj.getTime() - 10 * 60 * 1000
    ); // 10 min antes
    const margenTardanza = new Date(horaEntradaObj.getTime() + 15 * 60 * 1000); // 15 min después

    console.log(
      `⏰ Horario: ${horaEntradaHCorregida}:${horaEntradaM
        .toString()
        .padStart(2, "0")}`
    );
    console.log(`📊 Hora actual: ${horaActual.toLocaleTimeString()}`);
    console.log(
      `⏱️  Permite desde: ${margenAntesEntrada.toLocaleTimeString()}`
    );
    console.log(`⏱️  Tardanza hasta: ${margenTardanza.toLocaleTimeString()}`);

    // Determinar saludo
    let saludo = "Buenos días";
    const hora = horaActual.getHours();
    if (hora >= 12 && hora < 18) saludo = "Buenas tardes";
    else if (hora >= 18) saludo = "Buenas noches";

    // ✅ VALIDAR SEGÚN RANGOS DE TIEMPO
    if (horaActual < margenAntesEntrada) {
      const minutosRestantes = Math.round(
        (margenAntesEntrada - horaActual) / (60 * 1000)
      );

      return res.json({
        advertencia: `${saludo}. Tu turno es a las ${horaEntradaHCorregida}:${horaEntradaM
          .toString()
          .padStart(
            2,
            "0"
          )}. Faltan ${minutosRestantes} minutos. ¿Deseas registrar ahora?`,
        tieneTurno: true,
        tipoAdvertencia: "MUY_TEMPRANO",
      });
    }
    // ✅ VALIDAR SI ES TARDANZA (hasta 15 minutos después)
    else if (horaActual > horaEntradaObj && horaActual <= margenTardanza) {
      const minutosTardanza = Math.round(
        (horaActual - horaEntradaObj) / (60 * 1000)
      );

      return res.json({
        advertencia: `⚠️ ${saludo}. Estás ${minutosTardanza} minutos tarde. ¿Deseas registrar con tardanza?`,
        tieneTurno: true,
        tipoAdvertencia: "TARDANZA",
      });
    }
    // ✅ VALIDAR SI ES MUY TARDE (más de 15 minutos)
    else if (horaActual > margenTardanza) {
      const minutosTardanza = Math.round(
        (horaActual - horaEntradaObj) / (60 * 1000)
      );

      return res.json({
        advertencia: `⚠️ ${saludo}. Llegaste ${minutosTardanza} minutos tarde. ¿Deseas registrar igualmente?`,
        tieneTurno: true,
        tipoAdvertencia: "TARDANZA_EXTREMA",
      });
    }

    // ✅ SI NO HAY ADVERTENCIA (dentro del horario normal)
    return res.json({
      advertencia: null,
      tieneTurno: true,
      tipoAdvertencia: "PUNTUAL",
    });
  } catch (error) {
    console.error("❌ Error validando horario:", error);
    return res.json({
      advertencia: "Error al validar horario",
      tieneTurno: false,
      tipoAdvertencia: "ERROR",
    });
  }
});

// ✅ 1. EMPRESAS (ÚNICO)
router.get("/empresas", async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.query(
      "SELECT EmpresaID, Nombre FROM Empresas ORDER BY Nombre"
    );
    res.json({ success: true, empresas: result.recordset });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/fecha/:fecha", async (req, res) => {
  try {
    const { fecha } = req.params;
    console.log("📅 Admin Panel → Fecha solicitada:", fecha); // ← DEBUG
    const pool = await getConnection();
    const result = await pool.request().input("fecha", sql.Date, fecha).query(`
      SELECT a.*, e.Nombre, e.Apellidos, e.Cargo, e.EmpresaID, em.Nombre as EmpresaNombre
      FROM Asistencias a
      INNER JOIN Empleados e ON a.EmpleadoID = e.EmpleadoID
      INNER JOIN Empresas em ON e.EmpresaID = em.EmpresaID
      WHERE a.Fecha = @fecha
      ORDER BY e.Apellidos, e.Nombre
    `);
    console.log("📊 Registros encontrados:", result.recordset.length); // ← DEBUG
    res.json({ success: true, asistencias: result.recordset });
  } catch (error) {
    console.error("Error fecha específica:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ✅ 2. ASISTENCIAS (ÚNICO - /api/asistencias?fecha=2025-11-28&empresaId=1)
router.get("/", async (req, res) => {
  try {
    const { fecha, empresaId } = req.query;
    const fechaHoy = fecha || obtenerFechaPeru();
    const pool = await getConnection();

    let query = `
      SELECT a.*, e.Nombre, e.Apellidos, e.Cargo, e.EmpresaID, em.Nombre as EmpresaNombre
      FROM Asistencias a
      INNER JOIN Empleados e ON a.EmpleadoID = e.EmpleadoID
      INNER JOIN Empresas em ON e.EmpresaID = em.EmpresaID
      WHERE a.Fecha = @fecha
    `;
    let request = pool.request().input("fecha", sql.Date, fechaHoy);

    if (empresaId) {
      query += " AND e.EmpresaID = @empresaId";
      request = request.input("empresaId", sql.Int, empresaId);
    }

    query += " ORDER BY e.Apellidos, e.Nombre";

    const result = await request.query(query);

    res.json({
      success: true,
      asistencias: result.recordset,
      resumen: {
        totalRegistros: result.recordset.length,
        totalPresentes: result.recordset.filter(
          (r) => r.Estado === "Presente" || r.Estado === "Completado"
        ).length,
        totalTardanzas: result.recordset.filter((r) => r.Estado === "Tardanza")
          .length,
      },
    });
  } catch (error) {
    console.error("Error asistencias:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ✅ NUEVO: Endpoint para obtener registro de hoy
router.get("/hoy/:empleadoId", async (req, res) => {
  let pool;
  try {
    const { empleadoId } = req.params;
    const fechaHoy = obtenerFechaPeru();

    pool = await getConnection();

    const result = await pool
      .request()
      .input("empleadoId", sql.Int, empleadoId)
      .input("fecha", sql.Date, fechaHoy).query(`
                SELECT 
                    a.*,
                    e.Nombre,
                    e.Apellidos
                FROM Asistencias a
                INNER JOIN Empleados e ON a.EmpleadoID = e.EmpleadoID
                WHERE a.EmpleadoID = @empleadoId AND a.Fecha = @fecha
            `);

    if (result.recordset.length > 0) {
      res.json({
        success: true,
        asistencia: result.recordset[0],
      });
    } else {
      res.json({
        success: true,
        asistencia: null,
      });
    }
  } catch (error) {
    console.error("Error obteniendo registro de hoy:", error);
    res.status(500).json({
      success: false,
      message: "Error obteniendo registro",
    });
  }
});

// ✅ AGREGAR ESTE ENDPOINT PARA OBTENER HORARIO DEL EMPLEADO
router.get("/horario/:empleadoId", async (req, res) => {
  let pool;
  try {
    const { empleadoId } = req.params;
    const diaSemana = new Date().getDay() === 0 ? 7 : new Date().getDay();

    pool = await getConnection();

    const result = await pool
      .request()
      .input("empleadoId", sql.Int, empleadoId)
      .input("diaSemana", sql.Int, diaSemana).query(`
        SELECT he.HoraEntrada, he.HoraSalida, he.Activo
        FROM HorariosEmpleados he
        WHERE he.EmpleadoID = @empleadoId AND he.DiaSemana = @diaSemana AND he.Activo = 1
      `);

    if (result.recordset.length > 0) {
      res.json({
        success: true,
        horario: result.recordset[0],
        tieneTurno: true,
      });
    } else {
      res.json({
        success: true,
        horario: null,
        tieneTurno: false,
      });
    }
  } catch (error) {
    console.error("Error obteniendo horario:", error);
    res.status(500).json({
      success: false,
      message: "Error obteniendo horario",
    });
  }
});

// ✅ TUS POST (COPIAR DE TU CÓDIGO ORIGINAL)
router.post("/procesar-foto" /* TU CÓDIGO ORIGINAL */);
router.post("/entrada" /* TU CÓDIGO ORIGINAL */);
router.post("/salida" /* TU CÓDIGO ORIGINAL salida QUE YA TIENES */);
router.post("/validar-horario/:empleadoId" /* TU CÓDIGO ORIGINAL */);
router.get("/hoy/:empleadoId" /* TU CÓDIGO ORIGINAL */);
router.get("/horario/:empleadoId" /* TU CÓDIGO ORIGINAL */);

module.exports = router;
