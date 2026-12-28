# Troubleshooting

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| Browser says **refused to connect** | It switched to `https://`, and there is no HTTPS listener | Type `http://` in full, or use a private window |
| **502** from the load balancer | Instances are still starting, or the service behind is down | Wait a few minutes, then check the target group's health |
| Home page works, **DB Demo is empty** | App tier targets are unhealthy, or the API can't reach the database | Check `AppTierTargetGroup`, then see [API returns 500](#api-returns-500) |
| Session Manager says the **agent is not online** | No route to the internet, or the IAM role is missing | Check the subnet's route table, the public IP (web tier), and the instance profile |
| `Cannot find module` in PM2 logs | `npm ci` was not run in `app-tier` | Run it, then `pm2 restart index` |
| API is missing after a reboot | `pm2 save` was skipped, or the command printed by `pm2 startup` was not run | Run both, then create a new AMI |
| `npm run build` is **Killed** | The instance ran out of memory | Use `t3.small` for the instance that does the build |
| NGINX fails with **host not found in upstream** | The placeholder is still in `nginx.conf`, or the DNS name is wrong | Correct the `proxy_pass` line and run `sudo nginx -t` |
| **403** or **404** from NGINX | It can't read the build folder | Check that `web-tier/build/index.html` exists, then repeat the two `chmod` commands |

## API returns 500

The response is kept general on purpose. The real error is in the logs:

```bash
pm2 logs index --lines 50
```

| Message | Meaning |
| --- | --- |
| `AccessDeniedException` | The IAM role can't read the secret. Check the account ID and secret name in the inline policy |
| `ResourceNotFoundException` | The secret name doesn't match `DB_SECRET_ID`, or it is in another Region |
| `ETIMEDOUT` | The database security group doesn't allow the app tier, or the instance has no route to Secrets Manager |
| `Access denied for user` | The user name or password in the secret is wrong. Correct it, then run `pm2 restart index` |
| `Table 'webappdb.transactions' doesn't exist` | `schema.sql` was not run |

## Check each tier in turn

```bash
# On an app instance
curl http://localhost:4000/health
curl http://localhost:4000/transaction

# On a web instance
curl http://localhost/health
curl http://INTERNAL_LB_DNS/transaction
curl http://localhost/api/transaction
sudo tail -n 50 /var/log/nginx/error.log
```

The first command that fails shows which tier to look at.
