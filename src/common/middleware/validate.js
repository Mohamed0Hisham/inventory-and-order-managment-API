import { ValidationError } from "../errors.js";

function toDetails(issues) {
  return issues.flatMap((issue) => {
    const [location = "request", ...rest] = issue.path;

    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) => ({
        location,
        field: [...rest, key].join(".") || undefined,
        message: "Unknown field",
      }));
    }
    return [
      {
        location,
        field: rest.length > 0 ? rest.join(".") : undefined,
        message: issue.message,
      },
    ];
  });
}

export const validate = (schema) => (req, _res, next) => {
  const result = schema.safeParse({
    body: req.body,
    params: req.params,
    query: req.query,
  });
  if (!result.success)
    return next(new ValidationError(toDetails(result.error.issues)));

  req.valid = result.data;
  return next();
};
