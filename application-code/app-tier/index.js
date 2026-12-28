const transactionService = require('./TransactionService');
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');

const app = express();
const port = 4000;

app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(cors());

// Logs the full error for CloudWatch and sends the caller a generic message,
// so a database problem returns a 500 instead of stopping the process.
function fail(res, message, err) {
    console.error(`ERROR ${message}: ${err.message}`);
    res.status(500).json({ message });
}

// ROUTES FOR OUR API
// NGINX strips the /api prefix, so /api/transaction arrives here as /transaction.
// =======================================================

// HEALTH CHECK (used by the target group; does not touch the database)
app.get('/health', (req, res) => {
    res.json('This is the health check');
});

// ADD TRANSACTION
app.post('/transaction', async (req, res) => {
    const { amount, desc } = req.body;
    if (amount === undefined || amount === '' || !Number.isFinite(Number(amount))) {
        return res.status(400).json({ message: 'amount must be a number' });
    }
    try {
        await transactionService.addTransaction(Number(amount), desc || '');
        res.json({ message: 'added transaction successfully' });
    } catch (err) {
        fail(res, 'could not add the transaction', err);
    }
});

// GET ALL TRANSACTIONS
app.get('/transaction', async (req, res) => {
    try {
        res.json({ result: await transactionService.getAllTransactions() });
    } catch (err) {
        fail(res, 'could not get all transactions', err);
    }
});

// DELETE ALL TRANSACTIONS
app.delete('/transaction', async (req, res) => {
    try {
        await transactionService.deleteAllTransactions();
        res.json({ message: 'all transactions deleted' });
    } catch (err) {
        fail(res, 'could not delete all transactions', err);
    }
});

// GET ONE TRANSACTION (id in the JSON body)
app.get('/transaction/id', async (req, res) => {
    if (req.body.id === undefined) return res.status(400).json({ message: 'id is required' });
    try {
        const row = await transactionService.findTransactionById(req.body.id);
        if (!row) return res.status(404).json({ message: 'transaction not found' });
        res.json({ id: row.id, amount: row.amount, desc: row.description });
    } catch (err) {
        fail(res, 'could not get the transaction', err);
    }
});

// DELETE ONE TRANSACTION (id in the JSON body)
app.delete('/transaction/id', async (req, res) => {
    if (req.body.id === undefined) return res.status(400).json({ message: 'id is required' });
    try {
        const result = await transactionService.deleteTransactionById(req.body.id);
        if (result.affectedRows === 0) return res.status(404).json({ message: 'transaction not found' });
        res.json({ message: `transaction with id ${req.body.id} deleted` });
    } catch (err) {
        fail(res, 'could not delete the transaction', err);
    }
});

app.listen(port, () => {
    console.log(`App tier listening at http://localhost:${port}`);
});
