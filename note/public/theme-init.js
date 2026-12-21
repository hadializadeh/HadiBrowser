try { var theme = localStorage.getItem('hd-theme'); if (theme) document.documentElement.dataset.theme = theme; } catch (_) {}
