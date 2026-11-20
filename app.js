document.addEventListener("DOMContentLoaded", function () {
    // LinkedIn posts: 3D circular carousel (circular-carousel.js)
    const postsCarousel = window.CircularCarousel
        ? CircularCarousel(document.querySelector('.logos-slide'), {
            label: 'LinkedIn posts',
            preset: 'cylinder',
            intro: 'rise',
            cardWidth: 280,
            aspectRatio: 0.66,          // the posts are portrait screenshots (~2:3)
            objectFit: 'contain',       // show the whole post...
            cardBackground: '#1b1f23',  // ...letterboxed with LinkedIn's dark background
            minScale: 0.7,              // phones: keep the cards readable and let the sides of the ring clip
            speed: 14,
            gap: 25,
            tilt: -5,
            curve: 1,
            perspective: 2500,
            autoplay: 'drift',
            interval: 3,
            direction: 'left',
            momentum: 0.6,
            snap: true,
            pauseOnHover: true,
            focusOnClick: true,
            draggable: true,
            parallax: 0.3,
            stretch: 0.5,
            fadeColor: '#000000',
            depthFade: 0.55,
            innerShade: 0.6,
            cornerRadius: 12
        })
        : null;

    const prevBtn = document.querySelector('.prev-btn');
    const nextBtn = document.querySelector('.next-btn');

    if (postsCarousel && prevBtn && nextBtn) {
        prevBtn.addEventListener('click', postsCarousel.prev);
        nextBtn.addEventListener('click', postsCarousel.next);
    }

    // Home Section Arrow animation logic
    const homeSection = document.querySelector('.home-section');
    const arrowWrapper = homeSection ? homeSection.querySelector('.arrow-wrapper') : null;

    if (homeSection && arrowWrapper) {
        const arrowObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                const ratio = entry.intersectionRatio;
                arrowWrapper.style.opacity = ratio > 0.25 ? ratio : 0;
            });
        }, {
            root: null,
            threshold: Array.from({ length: 101 }, (_, i) => i / 100)
        });
        arrowObserver.observe(homeSection);
    }

    // Projects card logic (expand on click, play video on hover)
    const cards = document.querySelectorAll('.card-project');

    cards.forEach(card => {
        card.addEventListener('click', function (e) {
            if (e.target.closest('a')) return;
            this.classList.toggle('active');
        });

        const video = card.querySelector('video');
        if (video) {
            card.addEventListener('mouseenter', () => {
                const playPromise = video.play();
                if (playPromise !== undefined) {
                    playPromise.catch(error => {
                        console.error("Error attempting to play the video:", error);
                    });
                }
            });

            card.addEventListener('mouseleave', () => {
                video.pause();
                video.currentTime = 0;
            });
        }
    });
});
