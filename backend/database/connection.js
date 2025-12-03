const { Pool } = require('pg');

const pool = new Pool({
  user: process.env.PG_USER,         // usuario de PostgreSQL
  host: process.env.PG_HOST,         // host de la base de datos en Render
  database: process.env.PG_DATABASE, // nombre de la base de datos en Render
  password: process.env.PG_PASSWORD, // contraseña
  port: process.env.PG_PORT,         // puerto, usualmente 5432
  ssl: {
    rejectUnauthorized: false       // para que acepte conexión SSL sin error en Render
  },
  max: 10,
  idleTimeoutMillis: 30000
});

const getConnection = async () => {
  try {
    const client = await pool.connect();
    console.log('✅ Conectado a PostgreSQL correctamente');
    return client;
  } catch (error) {
    console.error('❌ Error conectando a PostgreSQL:', error.message);
    throw error;
  }
};

const closeConnection = async (client) => {
  try {
    if (client) {
      client.release();
      console.log('🔌 Conexión liberada');
    }
  } catch (error) {
    console.error('Error liberando conexión:', error);
  }
};

module.exports = {
  getConnection,
  closeConnection,
  pool
};