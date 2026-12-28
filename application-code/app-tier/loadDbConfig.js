const dbConfig = require('./DbConfig');

// Decides where the database credentials come from, in this order:
//   1. AWS Secrets Manager, when DB_SECRET_ID is set (how it runs on AWS)
//   2. DB_* environment variables (handy for local development)
//   3. DbConfig.js, which stays blank in this repository
async function loadDbConfig() {
    const database = process.env.DB_DATABASE || dbConfig.DB_DATABASE || 'webappdb';

    if (process.env.DB_SECRET_ID) {
        // Loaded here so the SDK is only needed when Secrets Manager is in use.
        const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
        const client = new SecretsManagerClient({ region: process.env.AWS_REGION || 'us-east-1' });
        const response = await client.send(new GetSecretValueCommand({ SecretId: process.env.DB_SECRET_ID }));
        const secret = JSON.parse(response.SecretString);
        return {
            host: process.env.DB_HOST || secret.host,
            port: Number(secret.port) || 3306,
            user: secret.username,
            password: secret.password,
            database
        };
    }

    return {
        host: process.env.DB_HOST || dbConfig.DB_HOST,
        port: Number(process.env.DB_PORT) || 3306,
        user: process.env.DB_USER || dbConfig.DB_USER,
        password: process.env.DB_PWD || dbConfig.DB_PWD,
        database
    };
}

module.exports = { loadDbConfig };
