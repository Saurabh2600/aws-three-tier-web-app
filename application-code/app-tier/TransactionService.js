const mysql = require('mysql2/promise');
const { loadDbConfig } = require('./loadDbConfig');

let poolPromise;

// Creates the connection pool on first use. If loading the credentials fails,
// the failure is not cached, so the next request tries again.
function getPool() {
    if (!poolPromise) {
        poolPromise = loadDbConfig()
            .then((config) => mysql.createPool({ ...config, connectionLimit: 10, decimalNumbers: true }))
            .catch((err) => {
                poolPromise = undefined;
                throw err;
            });
    }
    return poolPromise;
}

async function query(sql, params) {
    const pool = await getPool();
    const [result] = await pool.execute(sql, params);
    return result;
}

function addTransaction(amount, desc) {
    return query('INSERT INTO transactions (amount, description) VALUES (?, ?)', [amount, desc]);
}

function getAllTransactions() {
    return query('SELECT id, amount, description FROM transactions');
}

async function findTransactionById(id) {
    const rows = await query('SELECT id, amount, description FROM transactions WHERE id = ?', [id]);
    return rows[0];
}

function deleteAllTransactions() {
    return query('DELETE FROM transactions');
}

function deleteTransactionById(id) {
    return query('DELETE FROM transactions WHERE id = ?', [id]);
}

module.exports = {
    addTransaction,
    getAllTransactions,
    findTransactionById,
    deleteAllTransactions,
    deleteTransactionById
};
