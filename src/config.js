function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port)) throw new Error("Port number must be integer");

export const config = {
  port,
  database_url: required("DATABASE_URL"),
  nodeEnv: process.env.NODE_ENV ?? "development",
};
