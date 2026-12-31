# Request values the log never shows: the host code, guests' e-mail addresses and tokens.
Rails.application.config.filter_parameters += %i[code email token secret password passw jwt]
