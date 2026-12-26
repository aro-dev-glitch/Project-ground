function addFloatingCloud() {
    if (document.getElementById('floating-cloud-test')) {
        return;
    }

    const cloud = document.createElement('div');
    cloud.id = 'floating-cloud-test';
    document.body.appendChild(cloud);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', addFloatingCloud);
} else {
    addFloatingCloud();
}
