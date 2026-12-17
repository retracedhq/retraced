# CircleCI loads the tested image from this workflow's workspace.
FROM retraced:release
USER 1001:1001
ENTRYPOINT ["/src/replicated-auditlog-api", "--require-noop"]
